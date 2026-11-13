"""HTTP for data acquisition: polite requests that retry, and downloads that resume and verify.

Every request identifies the project in its User-Agent and carries no personal data. Transient
failures (connection errors, 429 and 5xx responses) are retried with exponential back-off; other
errors are raised at once.
"""

from __future__ import annotations

import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from pathlib import Path

import httpx

from vigilia.data.lock import sha256_file

USER_AGENT = "vigilia-research/0.1 (academic research software)"
RETRY_STATUS = frozenset({429, 500, 502, 503, 504})
DEFAULT_ATTEMPTS = 5
DEFAULT_BACKOFF_S = 2.0

Sleep = Callable[[float], None]


class DownloadError(RuntimeError):
    """A request or download that could not be completed."""


class _RetryableStatusError(Exception):
    pass


@dataclass(frozen=True)
class Download:
    """A completed, verified download."""

    path: Path
    size_bytes: int
    sha256: str


def make_client(
    *, transport: httpx.BaseTransport | None = None, timeout_s: float = 120.0
) -> httpx.Client:
    """An HTTP client with the project's User-Agent, redirects followed and sane timeouts."""
    return httpx.Client(
        headers={"User-Agent": USER_AGENT},
        follow_redirects=True,
        timeout=httpx.Timeout(timeout_s, connect=20.0),
        transport=transport,
    )


def _wait(attempt: int, backoff_s: float, sleep: Sleep) -> None:
    sleep(backoff_s * 2 ** (attempt - 1))


def get_with_retries(
    client: httpx.Client,
    url: str,
    *,
    params: Mapping[str, str] | None = None,
    headers: Mapping[str, str] | None = None,
    attempts: int = DEFAULT_ATTEMPTS,
    backoff_s: float = DEFAULT_BACKOFF_S,
    sleep: Sleep = time.sleep,
) -> httpx.Response:
    """GET ``url``, retrying transient failures; raise on any other error status."""
    for attempt in range(1, attempts + 1):
        try:
            response = client.get(url, params=params, headers=headers)
        except httpx.TransportError as exc:
            if attempt == attempts:
                raise DownloadError(f"GET {url} failed after {attempts} attempts: {exc}") from exc
        else:
            if response.status_code not in RETRY_STATUS:
                response.raise_for_status()
                return response
            if attempt == attempts:
                raise DownloadError(
                    f"GET {url} still returned {response.status_code} after {attempts} attempts"
                )
        _wait(attempt, backoff_s, sleep)
    raise AssertionError("unreachable")  # pragma: no cover


def download_file(
    client: httpx.Client,
    url: str,
    dest: Path,
    *,
    expected_sha256: str | None = None,
    attempts: int = DEFAULT_ATTEMPTS,
    backoff_s: float = DEFAULT_BACKOFF_S,
    sleep: Sleep = time.sleep,
) -> Download:
    """Download ``url`` to ``dest``, resuming a partial ``.part`` file, then verify it.

    The file is written to ``dest.part`` and renamed only after it is complete and, when
    ``expected_sha256`` is given, its checksum matches. Bytes are requested without content
    encoding, so resumed ranges line up with the file as stored on the server.
    """
    dest.parent.mkdir(parents=True, exist_ok=True)
    part = dest.with_name(dest.name + ".part")
    for attempt in range(1, attempts + 1):
        offset = part.stat().st_size if part.exists() else 0
        headers = {"Accept-Encoding": "identity"}
        if offset:
            headers["Range"] = f"bytes={offset}-"
        try:
            with client.stream("GET", url, headers=headers) as response:
                if offset and response.status_code == 416:
                    break  # the partial file is already complete
                if response.status_code in RETRY_STATUS:
                    raise _RetryableStatusError(str(response.status_code))
                response.raise_for_status()
                mode = "ab" if offset and response.status_code == 206 else "wb"
                with part.open(mode) as handle:
                    for chunk in response.iter_bytes():
                        handle.write(chunk)
            break
        except (httpx.TransportError, _RetryableStatusError) as exc:
            if attempt == attempts:
                raise DownloadError(
                    f"download of {url} failed after {attempts} attempts: {exc}"
                ) from exc
            _wait(attempt, backoff_s, sleep)
    digest = sha256_file(part)
    if expected_sha256 is not None and digest != expected_sha256:
        part.unlink()
        raise DownloadError(
            f"checksum mismatch for {url}: got {digest}, expected {expected_sha256}"
        )
    part.replace(dest)
    return Download(path=dest, size_bytes=dest.stat().st_size, sha256=digest)
