"""Check every locked raw data file: present, right size and SHA-256, and a readable archive index.

Writes ``docs/data/verification.json``. It reads the data and changes none of it.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"


def digest(path: Path) -> str:
    """The SHA-256 of a file, read in pieces."""
    h = hashlib.sha256()
    with path.open("rb") as f:
        while chunk := f.read(1 << 22):
            h.update(chunk)
    return h.hexdigest()


def check(entry: dict) -> dict:
    """What is wrong with one locked file, if anything."""
    path = DATA / entry["path"]
    out = {"path": entry["path"], "bytes": entry["size_bytes"], "problem": None}
    if not path.is_file():
        out["problem"] = "missing"
    elif path.stat().st_size != entry["size_bytes"]:
        out["problem"] = "wrong size"
    elif digest(path) != entry["sha256"]:
        out["problem"] = "wrong checksum"
    elif path.suffix == ".zip" and not list(path.parent.glob(path.stem + ".z01")):
        try:
            with zipfile.ZipFile(path) as z:
                out["members"] = len(z.infolist())
        except zipfile.BadZipFile:
            out["problem"] = "unreadable archive"
    return out


def main() -> None:
    """Check all datasets and write the report."""
    report = {}
    with ThreadPoolExecutor(4) as pool:
        for lock in sorted((ROOT / "configs" / "data_locks").glob("*.lock.json")):
            entries = json.loads(lock.read_text(encoding="utf-8"))["files"]
            files = list(pool.map(check, entries))
            bad = [f for f in files if f["problem"]]
            name = lock.name.removesuffix(".lock.json")
            report[name] = {
                "files": len(files),
                "bytes": sum(f["bytes"] for f in files),
                "verified": len(files) - len(bad),
                "problems": bad,
            }
            print(name, report[name]["verified"], "of", len(files), bad or "", flush=True)
    out = ROOT / "docs" / "data" / "verification.json"
    now = dt.datetime.now(dt.UTC).isoformat(timespec="seconds")
    out.write_text(
        json.dumps({"checked_at": now, "datasets": report}, indent=2) + "\n",
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
