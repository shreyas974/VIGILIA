"""The registry gate: no code downloads a dataset unless the manifest says it may.

A dataset may be downloaded only when it is registered with status ``registered``: its source,
licence and access terms are recorded and confirmed. Datasets whose terms are still to be
confirmed, or whose access has not been granted, are refused with the reason.
"""

from __future__ import annotations

from vigilia.registry import Dataset, Manifest, Status


class NotDownloadableError(PermissionError):
    """The manifest does not allow this dataset to be downloaded yet."""


_REASONS = {
    Status.TERMS_TO_CONFIRM: (
        "its terms are still to be confirmed: read them, record them in configs/datasets.yaml "
        "and set its status to 'registered'"
    ),
    Status.ACCESS_REQUESTED: "access has been requested but not yet granted",
    Status.NOT_REQUESTED: "access has not been requested",
}


def require_downloadable(dataset_id: str, manifest: Manifest) -> Dataset:
    """Return the dataset if it may be downloaded; otherwise raise with the reason."""
    dataset = manifest.get(dataset_id)
    if dataset.status is not Status.REGISTERED:
        raise NotDownloadableError(f"{dataset_id} cannot be downloaded: {_REASONS[dataset.status]}")
    return dataset
