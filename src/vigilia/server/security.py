"""Bounded request bodies and browser defenses for the local research service."""

from __future__ import annotations

import base64
import hashlib
import time
import uuid
from collections import OrderedDict

from starlette.types import ASGIApp, Message, Receive, Scope, Send

from vigilia.server.dashboard import READOUT_SCRIPT

SENSING_POLICY = (
    b"camera=(), microphone=(self), geolocation=(self), accelerometer=(self), gyroscope=(self)"
)
NO_SENSING_POLICY = b"camera=(), microphone=(), geolocation=()"


def permissions(path: str) -> bytes:
    """Only the session page may ask for the microphone, location and motion sensors."""
    return SENSING_POLICY if path == "/app" or path.startswith("/app/") else NO_SENSING_POLICY


class SecurityMiddleware:
    """No tracking cookies; each request gets a server-generated correlation identifier.

    In-process limits are suitable for the local single-worker prototype. Distributed deployments
    need an ingress limit or shared store; forwarded client headers are not trusted here.
    """

    def __init__(self, app: ASGIApp, max_body: int = 262144, per_minute: int = 120) -> None:
        self.app = app
        self.max_body = max_body
        self.per_minute = per_minute
        self.buckets: OrderedDict[str, tuple[int, int]] = OrderedDict()
        script = READOUT_SCRIPT.split("<script>", 1)[-1].split("</script>", 1)[0]
        digest = base64.b64encode(hashlib.sha256(script.encode()).digest()).decode()
        self.csp = (
            "default-src 'none'; script-src 'self' 'sha256-" + digest + "'; "
            "style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; "
            "font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; "
            "object-src 'none'"
        )

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        request_id = uuid.uuid4().hex

        async def secured(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = list(message.get("headers", []))
                headers.extend(
                    [
                        (b"x-request-id", request_id.encode()),
                        (b"content-security-policy", self.csp.encode()),
                        (b"x-content-type-options", b"nosniff"),
                        (b"x-frame-options", b"DENY"),
                        (b"referrer-policy", b"no-referrer"),
                        (b"permissions-policy", permissions(scope["path"])),
                    ]
                )
                if not scope["path"].startswith(("/api/v1/cities", "/assets/", "/models/")):
                    headers.append((b"cache-control", b"no-store"))
                message["headers"] = headers
            await send(message)

        async def reject(status: int, body: bytes) -> None:
            await secured(
                {
                    "type": "http.response.start",
                    "status": status,
                    "headers": [(b"content-type", b"application/json")],
                }
            )
            await secured({"type": "http.response.body", "body": body})

        if scope["path"].startswith(("/api/", "/v1/")):
            client = scope.get("client")
            key = str(client[0]) if client else "unknown"
            minute = int(time.monotonic() // 60)
            old, count = self.buckets.get(key, (minute, 0))
            count = count + 1 if old == minute else 1
            self.buckets[key] = (minute, count)
            self.buckets.move_to_end(key)
            if len(self.buckets) > 1024:
                self.buckets.popitem(last=False)
            if count > self.per_minute:
                await reject(429, b'{"detail":"Request rate exceeded; retry in one minute"}')
                return
        body = bytearray()
        more = True
        while more:
            chunk = await receive()
            if chunk["type"] == "http.disconnect":
                return
            body.extend(chunk.get("body", b""))
            if len(body) > self.max_body:
                await reject(413, b'{"detail":"Request body too large"}')
                return
            more = chunk.get("more_body", False)
        consumed = False

        async def replay() -> Message:
            nonlocal consumed
            if not consumed:
                consumed = True
                return {"type": "http.request", "body": bytes(body), "more_body": False}
            return await receive()

        await self.app(scope, replay, secured)
