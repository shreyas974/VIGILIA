"""Server storage in SQLite: contacts, alert requests and the research decision log.

Only pseudonymous user codes are stored (data management plan): no names, phone numbers, email
addresses or locations. Invitation tokens are stored as SHA-256 hashes, so a database copy cannot
be used to accept an invitation.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import secrets
import sqlite3
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Any

SCHEMA = """
CREATE TABLE IF NOT EXISTS contacts (
    contact_id TEXT PRIMARY KEY,
    user_code TEXT NOT NULL,
    token_sha256 TEXT NOT NULL UNIQUE,
    invited_at TEXT NOT NULL,
    accepted_at TEXT
);
CREATE TABLE IF NOT EXISTS alerts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_code TEXT NOT NULL,
    level INTEGER NOT NULL,
    reason TEXT NOT NULL,
    recipients TEXT NOT NULL,
    refused TEXT NOT NULL,
    delivered INTEGER NOT NULL,
    mode TEXT NOT NULL,
    received_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS decisions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_code TEXT NOT NULL,
    session_id TEXT NOT NULL,
    time_s REAL NOT NULL,
    level INTEGER NOT NULL,
    reason TEXT NOT NULL,
    payload TEXT NOT NULL,
    received_at TEXT NOT NULL
);
"""


def _now() -> str:
    return dt.datetime.now(dt.UTC).replace(microsecond=0).isoformat()


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


@dataclass(frozen=True)
class AlertOutcome:
    """What happened to an alert request."""

    recipients: list[str]  # accepted contacts of this user among those requested
    refused: list[str]  # requested ids that are not accepted contacts of this user (P9)
    delivered: bool
    mode: str


class Store:
    """Thread-safe access to the server database."""

    def __init__(self, path: Path | str) -> None:
        self._lock = threading.Lock()
        self._db = sqlite3.connect(str(path), check_same_thread=False)
        self._db.executescript(SCHEMA)

    def invite(self, user_code: str) -> tuple[str, str]:
        """A new contact id and the one-time token the contact uses to accept."""
        contact_id = f"c_{secrets.token_hex(8)}"
        token = secrets.token_urlsafe(24)
        with self._lock, self._db:
            self._db.execute(
                "INSERT INTO contacts VALUES (?, ?, ?, ?, NULL)",
                (contact_id, user_code, _hash(token), _now()),
            )
        return contact_id, token

    def accept(self, token: str) -> str | None:
        """Mark the invitation accepted; the contact id, or None for an unknown token."""
        with self._lock, self._db:
            row = self._db.execute(
                "SELECT contact_id FROM contacts WHERE token_sha256 = ?", (_hash(token),)
            ).fetchone()
            if row is None:
                return None
            self._db.execute(
                "UPDATE contacts SET accepted_at = COALESCE(accepted_at, ?) WHERE contact_id = ?",
                (_now(), row[0]),
            )
            return str(row[0])

    def contacts(self, user_code: str) -> list[dict[str, Any]]:
        """This user's contacts and whether each accepted."""
        with self._lock:
            rows = self._db.execute(
                "SELECT contact_id, accepted_at IS NOT NULL FROM contacts WHERE user_code = ? "
                "ORDER BY invited_at, contact_id",
                (user_code,),
            ).fetchall()
        return [{"contact_id": r[0], "accepted": bool(r[1])} for r in rows]

    def alert(
        self, user_code: str, level: int, reason: str, requested: list[str], *, mode: str
    ) -> AlertOutcome:
        """Record an alert request; only accepted contacts of the user are kept (P9).

        In pilot mode nothing is delivered (ADR-0002); delivery itself is not built yet.
        """
        accepted = {c["contact_id"] for c in self.contacts(user_code) if c["accepted"]}
        recipients = [c for c in requested if c in accepted]
        refused = [c for c in requested if c not in accepted]
        outcome = AlertOutcome(recipients, refused, delivered=False, mode=mode)
        with self._lock, self._db:
            self._db.execute(
                "INSERT INTO alerts (user_code, level, reason, recipients, refused, delivered, "
                "mode, received_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    user_code,
                    level,
                    reason,
                    json.dumps(recipients),
                    json.dumps(refused),
                    0,
                    mode,
                    _now(),
                ),
            )
        return outcome

    def log_decisions(
        self, user_code: str, session_id: str, decisions: list[dict[str, Any]]
    ) -> int:
        """Append decisions to the research log; returns how many were stored."""
        received = _now()
        rows = [
            (
                user_code,
                session_id,
                float(d["time_s"]),
                int(d["level"]),
                str(d["reason"]),
                json.dumps(d, sort_keys=True),
                received,
            )
            for d in decisions
        ]
        with self._lock, self._db:
            self._db.executemany(
                "INSERT INTO decisions (user_code, session_id, time_s, level, reason, payload, "
                "received_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                rows,
            )
        return len(rows)

    def counts(self) -> dict[str, int]:
        """Row counts for the dashboard."""
        with self._lock:
            return {
                table: int(self._db.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0])  # noqa: S608
                for table in ("contacts", "alerts", "decisions")
            }
