"""A small client for Socrata open-data portals such as DataSF.

It reads counts and pages of CSV through the portal's query API. An app token is optional; when
``$SOCRATA_APP_TOKEN`` is set it is sent so the portal applies higher rate limits.
"""

from __future__ import annotations

import gzip
import io
import os
import time
from collections.abc import Iterable, Iterator, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

import httpx
import polars as pl

from vigilia.data.http import DEFAULT_BACKOFF_S, Sleep, get_with_retries

APP_TOKEN_ENV_VAR = "SOCRATA_APP_TOKEN"  # noqa: S105 - the variable's name, not a secret
DEFAULT_PAGE_SIZE = 50_000


@dataclass(frozen=True)
class SocrataDataset:
    """One dataset on a Socrata portal, named by its four-by-four identifier."""

    domain: str
    four_by_four: str

    def resource_url(self, fmt: Literal["csv", "json"]) -> str:
        """The query endpoint in the given format."""
        return f"https://{self.domain}/resource/{self.four_by_four}.{fmt}"

    @property
    def metadata_url(self) -> str:
        """The dataset's metadata (columns, licence, update time)."""
        return f"https://{self.domain}/api/views/{self.four_by_four}.json"


def count_csv_rows(body: bytes) -> int:
    """Number of data rows in a CSV document with a header line (quoted newlines allowed)."""
    if not body.strip():
        return 0
    return pl.read_csv(io.BytesIO(body), infer_schema=False).height


def write_csv_pages(pages: Iterable[bytes], dest: Path) -> int:
    """Join CSV pages (each with a header) into one gzip file; return the number of data rows.

    The gzip header carries no timestamp, so the same rows always give the same bytes and the
    same checksum.
    """
    dest.parent.mkdir(parents=True, exist_ok=True)
    part = dest.with_name(dest.name + ".part")
    rows = 0
    header: bytes | None = None
    with part.open("wb") as raw, gzip.GzipFile(filename="", mode="wb", fileobj=raw, mtime=0) as out:
        for page in pages:
            if not page.strip():
                continue
            first_line, _, body = page.partition(b"\n")
            if header is None:
                header = first_line
                out.write(first_line + b"\n")
            elif first_line != header:
                raise ValueError("CSV pages have different headers")
            out.write(body if body.endswith(b"\n") or not body else body + b"\n")
            rows += count_csv_rows(page)
    part.replace(dest)
    return rows


class SocrataClient:
    """Counts and paged CSV queries against Socrata datasets."""

    def __init__(
        self,
        http: httpx.Client,
        *,
        app_token: str | None = None,
        page_size: int = DEFAULT_PAGE_SIZE,
        backoff_s: float = DEFAULT_BACKOFF_S,
        sleep: Sleep = time.sleep,
    ) -> None:
        token = app_token if app_token is not None else os.environ.get(APP_TOKEN_ENV_VAR)
        self._headers = {"X-App-Token": token} if token else {}
        self._http = http
        self._page_size = page_size
        self._backoff_s = backoff_s
        self._sleep = sleep

    def _get(self, url: str, params: dict[str, str]) -> httpx.Response:
        return get_with_retries(
            self._http,
            url,
            params=params,
            headers=self._headers,
            backoff_s=self._backoff_s,
            sleep=self._sleep,
        )

    def count(self, dataset: SocrataDataset, *, where: str | None = None) -> int:
        """The portal's own row count, optionally filtered by a SoQL ``where`` clause."""
        params = {"$select": "count(*) as n"}
        if where:
            params["$where"] = where
        payload = self._get(dataset.resource_url("json"), params).json()
        if not isinstance(payload, list) or len(payload) != 1 or "n" not in payload[0]:
            raise ValueError(f"unexpected count response from {dataset.four_by_four}: {payload!r}")
        return int(payload[0]["n"])

    def csv_pages(
        self,
        dataset: SocrataDataset,
        *,
        select: Sequence[str],
        where: str | None,
        order: str,
    ) -> Iterator[bytes]:
        """Yield the query result as CSV pages, each with its header line.

        ``order`` must sort rows uniquely, or paging may skip or repeat rows.
        """
        offset = 0
        while True:
            params = {
                "$select": ",".join(select),
                "$order": order,
                "$limit": str(self._page_size),
                "$offset": str(offset),
            }
            if where:
                params["$where"] = where
            body = self._get(dataset.resource_url("csv"), params).content
            yield body
            if count_csv_rows(body) < self._page_size:
                return
            offset += self._page_size
