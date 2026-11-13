"""A fake Socrata portal for tests.

SYNTHETIC DATA: every row here is invented to exercise code paths. It is never used in any
reported result, and no test reaches the network.
"""

from __future__ import annotations

from collections.abc import Sequence

import httpx


def to_csv(columns: Sequence[str], rows: Sequence[dict[str, str]]) -> bytes:
    """CSV the way Socrata writes it: quoted header and values, empty fields left bare."""
    header = ",".join(f'"{c}"' for c in columns)
    body = [",".join(f'"{row[c]}"' if row.get(c) else "" for c in columns) for row in rows]
    return ("\n".join([header, *body]) + "\n").encode("utf-8")


def sf_row(cad: str, received: str, **overrides: str) -> dict[str, str]:
    """One SYNTHETIC closed-call row with plausible field formats (values are invented)."""
    row = {
        "cad_number": cad,
        "received_datetime": received,
        "entry_datetime": received,
        "dispatch_datetime": received,
        "enroute_datetime": received,
        "onscene_datetime": received,
        "close_datetime": received,
        "call_type_original": "240",
        "call_type_original_desc": "ASSAULT / BATTERY",
        "call_type_final": "240",
        "call_type_final_desc": "ASSAULT / BATTERY",
        "priority_original": "A",
        "priority_final": "A",
        "agency": "Police",
        "disposition": "HAN",
        "onview_flag": "N",
        "sensitive_call": "false",
        "intersection_id": "1",
        "intersection_point": "POINT (-122.41 37.77)",
        "supervisor_district": "6",
        "analysis_neighborhood": "Mission",
        "police_district": "MISSION",
        "data_as_of": received,
        "data_updated_at": received,
        "data_loaded_at": received,
        "id": f"row-{cad}",
        "call_last_updated_at": received,
    }
    row.update(overrides)
    return row


class FakePortal:
    """Serves counts and paged CSV for SYNTHETIC rows, keyed by the request's ``$where``."""

    def __init__(
        self,
        rows_by_where: dict[str | None, list[dict[str, str]]],
        *,
        counts: dict[str | None, list[int]] | None = None,
    ) -> None:
        self.rows_by_where = rows_by_where
        self.counts = counts or {}
        self.requests: list[httpx.Request] = []

    def handler(self, request: httpx.Request) -> httpx.Response:
        """Answer one request the way the portal's query API would."""
        self.requests.append(request)
        params = request.url.params
        where = params.get("$where")
        rows = self.rows_by_where.get(where, [])
        if request.url.path.endswith(".json"):
            queued = self.counts.get(where)
            count = queued.pop(0) if queued else len(rows)
            return httpx.Response(200, json=[{"n": str(count)}])
        offset = int(params.get("$offset", "0"))
        limit = int(params.get("$limit", "50000"))
        columns = params["$select"].split(",")
        return httpx.Response(200, content=to_csv(columns, rows[offset : offset + limit]))

    def transport(self) -> httpx.MockTransport:
        """A transport that routes every request to this portal."""
        return httpx.MockTransport(self.handler)
