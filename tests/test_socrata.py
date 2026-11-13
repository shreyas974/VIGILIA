"""Tests for the Socrata client and CSV page joining (fake portal, SYNTHETIC rows)."""

from __future__ import annotations

import gzip
from pathlib import Path

import httpx
import pytest

from fake_portal import FakePortal, sf_row, to_csv
from vigilia.data.http import make_client
from vigilia.data.lock import sha256_file
from vigilia.data.socrata import (
    APP_TOKEN_ENV_VAR,
    SocrataClient,
    SocrataDataset,
    count_csv_rows,
    write_csv_pages,
)

DATASET = SocrataDataset("portal.example", "abcd-1234")
WHERE = "received_datetime >= '2016-01-01T00:00:00'"
ROWS = [sf_row(f"16000000{i}", f"2016-01-01T00:0{i}:00.000") for i in range(5)]


def _client(portal: FakePortal, **kwargs: object) -> tuple[httpx.Client, SocrataClient]:
    http = make_client(transport=portal.transport())
    return http, SocrataClient(http, sleep=lambda _s: None, **kwargs)  # type: ignore[arg-type]


def test_urls() -> None:
    assert DATASET.resource_url("csv") == "https://portal.example/resource/abcd-1234.csv"
    assert DATASET.metadata_url == "https://portal.example/api/views/abcd-1234.json"


def test_count() -> None:
    portal = FakePortal({WHERE: ROWS, None: ROWS * 2})
    http, client = _client(portal)
    with http:
        assert client.count(DATASET, where=WHERE) == 5
        assert client.count(DATASET) == 10
    assert portal.requests[0].url.params["$select"] == "count(*) as n"


def test_count_rejects_unexpected_payloads() -> None:
    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"error": "nope"})

    http = make_client(transport=httpx.MockTransport(handler))
    with http, pytest.raises(ValueError, match="unexpected count response"):
        SocrataClient(http).count(DATASET)


@pytest.mark.parametrize(("rows", "requests"), [(5, 3), (4, 3), (1, 1), (0, 1)])
def test_csv_pages_stop_after_a_short_page(rows: int, requests: int) -> None:
    portal = FakePortal({WHERE: ROWS[:rows]})
    http, client = _client(portal, page_size=2)
    with http:
        pages = list(
            client.csv_pages(DATASET, select=["cad_number"], where=WHERE, order="cad_number")
        )
    assert len(pages) == requests
    assert sum(count_csv_rows(p) for p in pages) == rows
    offsets = [r.url.params["$offset"] for r in portal.requests]
    assert offsets == [str(2 * i) for i in range(requests)]
    assert portal.requests[0].url.params["$order"] == "cad_number"


def test_app_token_is_sent_only_when_configured(monkeypatch: pytest.MonkeyPatch) -> None:
    portal = FakePortal({None: ROWS})
    monkeypatch.setenv(APP_TOKEN_ENV_VAR, "token-from-env")
    http, client = _client(portal)
    with http:
        client.count(DATASET)
    assert portal.requests[-1].headers["X-App-Token"] == "token-from-env"

    monkeypatch.delenv(APP_TOKEN_ENV_VAR)
    http, client = _client(portal)
    with http:
        client.count(DATASET)
    assert "X-App-Token" not in portal.requests[-1].headers


def test_count_csv_rows_handles_quoted_newlines() -> None:
    assert count_csv_rows(b'"a","b"\n"1","two\nlines"\n"3","4"\n') == 2
    assert count_csv_rows(b"") == 0


def test_write_csv_pages_joins_pages_deterministically(tmp_path: Path) -> None:
    columns = ["cad_number", "received_datetime"]
    pages = [to_csv(columns, ROWS[:2]), to_csv(columns, ROWS[2:4]), b"", to_csv(columns, ROWS[4:])]
    first, second = tmp_path / "a.csv.gz", tmp_path / "b.csv.gz"
    assert write_csv_pages(pages, first) == 5
    assert write_csv_pages(pages, second) == 5
    assert sha256_file(first) == sha256_file(second)  # no timestamp in the gzip header
    text = gzip.decompress(first.read_bytes()).decode("utf-8")
    assert text == to_csv(columns, ROWS).decode("utf-8")


def test_write_csv_pages_rejects_mismatched_headers(tmp_path: Path) -> None:
    pages = [to_csv(["a"], [{"a": "1"}]), to_csv(["b"], [{"b": "2"}])]
    with pytest.raises(ValueError, match="different headers"):
        write_csv_pages(pages, tmp_path / "x.csv.gz")
