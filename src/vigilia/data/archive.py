"""Copies of the raw downloads in Google Drive, made and checked with rclone.

The archive holds exact copies of ``raw/<dataset>/`` so the local copy of a large, fully processed
download can be removed and restored later. Each upload is followed by ``rclone check``, which
compares every file's size and MD5 with Drive's own record; only a dataset that checks cleanly is
recorded in ``configs/data_archive.json`` with its lock digest. Raw files never change (handling
rules), so the lock digest identifies exactly what was archived.

rclone must be installed and given a remote (default ``gdrive``) with the ``drive.file``
scope, which lets it see only the files it created, never the rest of the person's Drive::

    rclone config create gdrive drive scope=drive.file

Usage::

    python -m vigilia.data.archive upload fsd50k tau_urban_2020_mobile
    python -m vigilia.data.archive check fsd50k
    python -m vigilia.data.archive restore fsd50k   # then: vigilia.data.files verify fsd50k
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import shutil
import subprocess
from collections.abc import Callable, Sequence
from pathlib import Path

from vigilia.data.lock import read_lock
from vigilia.data.paths import data_root, dataset_dir, repo_root

REMOTE = "gdrive"
SKIP = ["--exclude", "*.part"]  # downloads still in progress
FOLDER = "VIGILIA-archive/raw"
RECORD = Path("configs") / "data_archive.json"
Runner = Callable[[Sequence[str]], int]


def _run(command: Sequence[str]) -> int:
    return subprocess.run(list(command), check=False).returncode  # noqa: S603


def _target(dataset_id: str, remote: str) -> str:
    return f"{remote}:{FOLDER}/{dataset_id}"


def rclone() -> str:
    """Path of the rclone program, or an explanation of how to install it."""
    found = shutil.which("rclone")
    if found is None:
        raise FileNotFoundError("rclone is not installed (see docs/data/archive.md)")
    return found


def check(dataset_id: str, *, root: Path, remote: str = REMOTE, run: Runner = _run) -> bool:
    """Whether every local raw file has an identical copy in the archive (size and MD5)."""
    source = dataset_dir("raw", dataset_id, root=root)
    command = [rclone(), "check", str(source), _target(dataset_id, remote), "--one-way", *SKIP]
    return run(command) == 0


def upload(
    dataset_id: str, *, root: Path, repo: Path, remote: str = REMOTE, run: Runner = _run
) -> bool:
    """Copy a dataset's raw files to the archive, check them, and record the result."""
    source = dataset_dir("raw", dataset_id, root=root)
    if not source.is_dir():
        raise FileNotFoundError(f"no raw files for {dataset_id}")
    copy = [rclone(), "copy", str(source), _target(dataset_id, remote), "--transfers", "2", *SKIP]
    if run([*copy, "--progress", "--stats-one-line"]) != 0:
        return False
    if not check(dataset_id, root=root, remote=remote, run=run):
        return False
    path = repo / RECORD
    record = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    record[dataset_id] = {
        "remote": _target(dataset_id, remote),
        "lock_sha256": read_lock(dataset_id, repo=repo).digest(),
        "checked_at": dt.datetime.now(dt.UTC).replace(microsecond=0).isoformat(),
    }
    path.write_text(json.dumps(record, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return True


def restore(dataset_id: str, *, root: Path, remote: str = REMOTE, run: Runner = _run) -> bool:
    """Copy an archived dataset back into ``raw/``; verify it against its lock afterwards."""
    target = dataset_dir("raw", dataset_id, root=root)
    target.mkdir(parents=True, exist_ok=True)
    return (
        run([rclone(), "copy", _target(dataset_id, remote), str(target), "--transfers", "2"]) == 0
    )


def main(argv: list[str] | None = None) -> int:
    """Command-line entry point."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    parser.add_argument("command", choices=("upload", "check", "restore"))
    parser.add_argument("datasets", nargs="+")
    parser.add_argument("--remote", default=REMOTE)
    args = parser.parse_args(argv)
    root, repo = data_root(), repo_root()
    failed = []
    for dataset_id in args.datasets:
        if args.command == "upload":
            ok = upload(dataset_id, root=root, repo=repo, remote=args.remote)
        elif args.command == "check":
            ok = check(dataset_id, root=root, remote=args.remote)
        else:
            ok = restore(dataset_id, root=root, remote=args.remote)
        print(f"{dataset_id}: {'ok' if ok else 'FAILED'}", flush=True)
        if not ok:
            failed.append(dataset_id)
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
