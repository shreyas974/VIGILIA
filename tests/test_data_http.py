"""Tests for retrying requests and resumable, verified downloads (no network: mock transport)."""

from __future__ import annotations

import hashlib
from pathlib import Path

import httpx
import pytest

from vigilia.data.http import (
    USER_AGENT,
    DownloadError,
    download_file,
    get_with_retries,
    make_client,
)

CONTENT = bytes(range(256)) * 40  # 10,240 bytes of test content


class _Sleeps:
    def __init__(self) -> None:
        self.calls: list[float] = []

    def __call__(self, seconds: float) -> None:
        self.calls.append(seconds)


def _client(handler: httpx.MockTransport) -> httpx.Client:
    return make_client(transport=handler)


def test_get_retries_transient_status_with_backoff() -> None:
    statuses = iter([503, 429, 200])

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers["User-Agent"] == USER_AGENT
        return httpx.Response(next(statuses), json={"ok": True})

    sleeps = _Sleeps()
    with _client(httpx.MockTransport(handler)) as client:
        response = get_with_retries(client, "https://example.org/x", backoff_s=1.0, sleep=sleeps)
    assert response.json() == {"ok": True}
    assert sleeps.calls == [1.0, 2.0]


def test_get_gives_up_after_the_last_attempt() -> None:
    failing = httpx.MockTransport(lambda _r: httpx.Response(502))
    with _client(failing) as client, pytest.raises(DownloadError, match="502"):
        get_with_retries(client, "https://example.org/x", attempts=3, sleep=_Sleeps())


def test_get_does_not_retry_client_errors() -> None:
    calls = 0

    def handler(_request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        return httpx.Response(404)

    with _client(httpx.MockTransport(handler)) as client, pytest.raises(httpx.HTTPStatusError):
        get_with_retries(client, "https://example.org/x", sleep=_Sleeps())
    assert calls == 1


def test_get_retries_connection_errors() -> None:
    attempts = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal attempts
        attempts += 1
        if attempts < 3:
            raise httpx.ConnectError("refused", request=request)
        return httpx.Response(200, text="fine")

    with _client(httpx.MockTransport(handler)) as client:
        response = get_with_retries(client, "https://example.org/x", sleep=_Sleeps())
    assert response.text == "fine" and attempts == 3

    def always_down(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused", request=request)

    down = httpx.MockTransport(always_down)
    with _client(down) as client, pytest.raises(DownloadError, match="failed after 2 attempts"):
        get_with_retries(client, "https://example.org/x", attempts=2, sleep=_Sleeps())


def _range_server(content: bytes, *, honour_range: bool = True) -> httpx.MockTransport:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers["Accept-Encoding"] == "identity"
        wanted = request.headers.get("Range")
        if wanted and honour_range:
            start = int(wanted.removeprefix("bytes=").removesuffix("-"))
            if start >= len(content):
                return httpx.Response(416)
            return httpx.Response(206, content=content[start:])
        return httpx.Response(200, content=content)

    return httpx.MockTransport(handler)


def test_download_writes_verified_file(tmp_path: Path) -> None:
    dest = tmp_path / "sub" / "file.bin"
    with _client(_range_server(CONTENT)) as client:
        result = download_file(
            client,
            "https://example.org/f",
            dest,
            expected_sha256=hashlib.sha256(CONTENT).hexdigest(),
        )
    assert dest.read_bytes() == CONTENT
    assert result.size_bytes == len(CONTENT)
    assert not dest.with_name("file.bin.part").exists()


@pytest.mark.parametrize("honour_range", [True, False])
def test_download_resumes_or_restarts_a_partial_file(tmp_path: Path, honour_range: bool) -> None:
    dest = tmp_path / "file.bin"
    dest.with_name("file.bin.part").write_bytes(CONTENT[:4000])
    with _client(_range_server(CONTENT, honour_range=honour_range)) as client:
        download_file(client, "https://example.org/f", dest)
    assert dest.read_bytes() == CONTENT


def test_download_of_an_already_complete_part_file(tmp_path: Path) -> None:
    dest = tmp_path / "file.bin"
    dest.with_name("file.bin.part").write_bytes(CONTENT)
    with _client(_range_server(CONTENT)) as client:
        result = download_file(client, "https://example.org/f", dest)
    assert result.sha256 == hashlib.sha256(CONTENT).hexdigest()


def test_download_checksum_mismatch_removes_the_partial_file(tmp_path: Path) -> None:
    dest = tmp_path / "file.bin"
    with _client(_range_server(CONTENT)) as client, pytest.raises(DownloadError, match="checksum"):
        download_file(client, "https://example.org/f", dest, expected_sha256="0" * 64)
    assert not dest.exists()
    assert not dest.with_name("file.bin.part").exists()


def test_download_retries_server_errors_then_fails(tmp_path: Path) -> None:
    statuses = iter([503, 200])

    def flaky(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(next(statuses), content=CONTENT)

    sleeps = _Sleeps()
    with _client(httpx.MockTransport(flaky)) as client:
        download_file(client, "https://example.org/f", tmp_path / "a.bin", sleep=sleeps)
    assert (tmp_path / "a.bin").read_bytes() == CONTENT and len(sleeps.calls) == 1

    broken = httpx.MockTransport(lambda _r: httpx.Response(500))
    with _client(broken) as client, pytest.raises(DownloadError, match="failed after 2 attempts"):
        download_file(
            client, "https://example.org/f", tmp_path / "b.bin", attempts=2, sleep=_Sleeps()
        )
