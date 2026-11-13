"""Data acquisition: registry-gated downloads, checksummed locks, validation and archiving.

Nothing here invents data. Every dataset is fetched from its publisher, recorded in a lock with
its checksums, and validated before use. Held-out periods are counted but never explored.
"""

from vigilia.data.guard import NotDownloadableError, require_downloadable
from vigilia.data.lock import DataLock, LockedFile, read_lock, sha256_file, verify_lock, write_lock
from vigilia.data.paths import DATA_ENV_VAR, data_root, dataset_dir, repo_root
from vigilia.data.periods import HeldOutDataError, Month, assert_explorable, period_of

__all__ = [
    "DATA_ENV_VAR",
    "DataLock",
    "HeldOutDataError",
    "LockedFile",
    "Month",
    "NotDownloadableError",
    "assert_explorable",
    "data_root",
    "dataset_dir",
    "period_of",
    "read_lock",
    "repo_root",
    "require_downloadable",
    "sha256_file",
    "verify_lock",
    "write_lock",
]
