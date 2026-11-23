"""Sound expert: develop on FSD50K development clips, freeze, then test H2 once.

``develop`` trains the head on the publisher's development "train" clips, fits Platt scaling on
the "val" clips, reports threshold-free validation results for the expert, raw YAMNet and the
loudness baseline, and freezes the head. ``test`` records the opening of the FSD50K evaluation
split in the log first, then scores every evaluation clip once (H2 as amended in protocol v1.1:
clip-level AUPRC for any target sound, because FSD50K labels have no event times).

Clip scores: the expert's pooled probability; raw YAMNet's highest score over frames and over the
target classes it covers (all 15); the loudest frame's RMS level for the loudness baseline.

Usage::

    python -m vigilia.sound.run develop
    python -m vigilia.sound.run test --opened-by "Name, role"
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
from dataclasses import asdict
from pathlib import Path
from typing import Any

import numpy as np
import numpy.typing as npt
import polars as pl

from vigilia.data.lock import read_lock
from vigilia.data.opening import is_logged, record
from vigilia.data.paths import data_root, dataset_dir, repo_root
from vigilia.evaluation import binary
from vigilia.evaluation.bootstrap import unit_bootstrap
from vigilia.protocol import load_labels
from vigilia.sound import fsd50k, tau
from vigilia.sound.embed import Store, load_store
from vigilia.sound.head import HeadWeights, SoundCalibration, calibrate, score, train

CARD = Path("docs") / "models" / "sound_v1.json"
HEAD_FILE = Path("models") / "sound_head_v1.npz"
DEV_EMBEDDINGS = "embeddings_dev"
EVAL_EMBEDDINGS = "embeddings_eval"
Array = npt.NDArray[np.float64]


def _code_digest(repo: Path) -> str:
    digest = hashlib.sha256()
    for folder in ("sound", "evaluation", "third_party/yamnet"):
        for path in sorted((repo / "src" / "vigilia" / folder).glob("*.py")):
            digest.update(f"{folder}/{path.name}".encode())
            digest.update(path.read_bytes())
    return digest.hexdigest()


def subset(store: Store, clips: npt.NDArray[np.int64]) -> tuple[np.ndarray, np.ndarray]:
    """Embeddings and offsets of the chosen clips, in the given order."""
    lengths = np.diff(store.offset)[clips]
    rows = np.concatenate([np.arange(store.offset[c], store.offset[c + 1]) for c in clips])
    return store.embeddings[rows], np.r_[0, np.cumsum(lengths)].astype(np.int64)


def scored_targets(root: Path) -> list[str]:
    """Target classes that FSD50K labels (8 of the 15; protocol amendment v1.1)."""
    covered = fsd50k.vocabulary_coverage(root)
    groups = load_labels().sound.target_groups
    return [mid for g in groups.values() for mid, name in g.items() if covered[name]]


def yamnet_score(store: Store, clips: npt.NDArray[np.int64], targets: list[str]) -> Array:
    """Raw YAMNet: highest score over frames and over the given target classes."""
    columns = [store.tracked.index(m) for m in targets if m in store.tracked]
    best = store.scores[:, columns].astype(np.float64).max(axis=1)
    return np.array([np.max(best[store.offset[c] : store.offset[c + 1]]) for c in clips])


def loudness_score(store: Store, clips: npt.NDArray[np.int64]) -> Array:
    """Loudness baseline: RMS level of the loudest frame."""
    return np.array([np.max(store.rms_db[store.offset[c] : store.offset[c + 1]]) for c in clips])


def _aligned(store: Store, labels: pl.DataFrame) -> tuple[npt.NDArray[np.int64], pl.DataFrame]:
    """Store index of each labelled clip, with the labels in the same order."""
    position = {str(c): i for i, c in enumerate(store.clip)}
    missing = [c for c in labels["clip"].to_list() if c not in position]
    if missing:
        raise RuntimeError(f"{len(missing)} labelled clips have no embeddings, e.g. {missing[:3]}")
    return np.array([position[c] for c in labels["clip"].to_list()]), labels


def _threshold_free(y: Array, scores: dict[str, Array]) -> dict[str, Any]:
    return {
        name: {"auprc": binary.average_precision(y, s), "roc_auc": binary.roc_auc(y, s)}
        for name, s in scores.items()
    }


def develop(root: Path, repo: Path) -> dict[str, Any]:
    """Train on development "train" clips, calibrate on "val" clips, freeze the head."""
    folder = dataset_dir("processed", fsd50k.DATASET_ID, root=root)
    store = load_store(folder / DEV_EMBEDDINGS)
    index, labels = _aligned(store, fsd50k.development_labels(root))
    y_all = labels["target"].cast(pl.Float64).to_numpy()
    is_train = (labels["split"] == "train").to_numpy()
    train_clips, val_clips = index[is_train], index[~is_train]
    embeddings, offset = subset(store, train_clips)
    weights = train(embeddings, offset, y_all[is_train])
    del embeddings
    val_embeddings, val_offset = subset(store, val_clips)
    _, pooled = score(weights, val_embeddings, val_offset)
    y_val = y_all[~is_train]
    calibration = calibrate(pooled, y_val)
    llr = calibration.clip_llr(pooled)
    head_path = folder / HEAD_FILE
    card = {
        "version": 1,
        "frozen_at": dt.datetime.now(dt.UTC).replace(microsecond=0).isoformat(),
        "code_sha256": _code_digest(repo),
        "data_lock_sha256": {
            "fsd50k": read_lock("fsd50k", repo=repo).digest(),
            "yamnet": read_lock("yamnet", repo=repo).digest(),
        },
        "head": {"file": str(HEAD_FILE), "sha256": weights.save(head_path)},
        "target_classes_in_fsd50k": scored_targets(root),
        "calibration": {"platt": asdict(calibration.platt), "prior": calibration.prior},
        "development": {
            "train_clips": int(train_clips.size),
            "train_target_clips": int(y_all[is_train].sum()),
            "validation_clips": int(val_clips.size),
            "validation_target_clips": int(y_val.sum()),
            "validation": _threshold_free(
                y_val,
                {
                    "expert": pooled,
                    "yamnet": yamnet_score(store, val_clips, scored_targets(root)),
                    "loudness": loudness_score(store, val_clips),
                },
            ),
            "validation_cllr_after_fitting_on_it": binary.cllr(y_val, llr),
            "validation_min_cllr": binary.min_cllr(y_val, pooled),
        },
    }
    path = repo / CARD
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(card, indent=2) + "\n", encoding="utf-8")
    return card


def _tau_store(root: Path) -> Store:
    parts = sorted(
        (dataset_dir("processed", tau.DATASET_ID, root=root) / "embeddings").glob("part_*")
    )
    stores = [load_store(p) for p in parts]
    if not stores:
        raise FileNotFoundError("no TAU embeddings: run python -m vigilia.sound.tau embed")
    offsets, base = [], 0
    for st in stores:
        offsets.append(st.offset[:-1] + base)
        base += int(st.offset[-1])
    return Store(
        clip=np.concatenate([st.clip for st in stores]),
        offset=np.r_[np.concatenate(offsets), base].astype(np.int64),
        embeddings=np.concatenate([st.embeddings for st in stores]),
        scores=np.concatenate([st.scores for st in stores]),
        rms_db=np.concatenate([st.rms_db for st in stores]),
        tracked=stores[0].tracked,
    )


def operating_point(root: Path, repo: Path) -> dict[str, Any]:
    """Set the detection threshold on TAU validation audio (1.0 false alarm per hour).

    Runs after ``develop`` and before any sound test split is opened; it adds the threshold to
    the frozen card.
    """
    if is_logged(fsd50k.DATASET_ID, fsd50k.TEST_SPLIT, repo=repo) or is_logged(
        tau.DATASET_ID, tau.TEST_SPLIT, repo=repo
    ):
        raise PermissionError("the operating point must be fixed before any sound test opening")
    card = json.loads((repo / CARD).read_text(encoding="utf-8"))
    folder = dataset_dir("processed", fsd50k.DATASET_ID, root=root)
    weights = HeadWeights.load(folder / card["head"]["file"], card["head"]["sha256"])
    calibration = SoundCalibration(
        platt=binary.Platt(**card["calibration"]["platt"]), prior=card["calibration"]["prior"]
    )
    store = _tau_store(root)
    meta = tau.metadata(root)
    index, _ = _aligned(store, meta.filter(pl.col("split") == "train"))
    embeddings, offset = subset(store, index)
    smoothed, _ = score(weights, embeddings, offset)
    llr = calibration.frame_llr(smoothed)
    threshold, curve = tau.operating_threshold(llr, offset)
    card["operating_point"] = {
        "frame_llr_threshold": threshold,
        "target_false_alarms_per_hour": tau.TARGET_FALSE_ALARMS_PER_HOUR,
        "validation_recordings": int(index.size),
        "validation_hours": index.size * tau.CLIP_SECONDS / 3600,
        "validation_false_alarms_per_hour": tau.false_alarms_per_hour(llr, offset, threshold),
        "curve": curve[:: max(1, len(curve) // 50)],
    }
    (repo / CARD).write_text(json.dumps(card, indent=2) + "\n", encoding="utf-8")
    result: dict[str, Any] = card["operating_point"]
    return result


def test(root: Path, repo: Path, *, opened_by: str) -> dict[str, Any]:
    """Log the opening, then score the frozen expert on the FSD50K evaluation split once."""
    card = json.loads((repo / CARD).read_text(encoding="utf-8"))
    if card["code_sha256"] != _code_digest(repo):
        raise RuntimeError("sound code changed since the head was frozen")
    folder = dataset_dir("processed", fsd50k.DATASET_ID, root=root)
    weights = HeadWeights.load(folder / card["head"]["file"], card["head"]["sha256"])
    calibration = SoundCalibration(
        platt=binary.Platt(**card["calibration"]["platt"]), prior=card["calibration"]["prior"]
    )
    if not is_logged(fsd50k.DATASET_ID, fsd50k.TEST_SPLIT, repo=repo):
        record(
            fsd50k.DATASET_ID,
            fsd50k.TEST_SPLIT,
            repo=repo,
            protocol_version="v1.1",
            code_version=(
                f"sound code sha256 {card['code_sha256'][:16]}; frozen {card['frozen_at']}"
            ),
            opened_by=opened_by,
            reason="H2 (as amended in v1.1) and the O1.2 Cllr target: score the frozen expert once",
        )
    store = load_store(folder / EVAL_EMBEDDINGS)
    index, labels = _aligned(store, fsd50k.evaluation_labels(root, repo))
    y = labels["target"].cast(pl.Float64).to_numpy()
    embeddings, offset = subset(store, index)
    _, pooled = score(weights, embeddings, offset)
    llr = calibration.clip_llr(pooled)
    probability = binary.sigmoid(binary.logit(calibration.prior) + llr)
    raw = yamnet_score(store, index, scored_targets(root))
    loud = loudness_score(store, index)
    clip_ids = labels["clip"].to_numpy()

    def h2(w: Array) -> float:
        return binary.average_precision(y, pooled, w) - binary.average_precision(y, raw, w)

    ece, diagram = binary.expected_calibration_error(y, probability)
    report: dict[str, Any] = {
        "clips": int(y.size),
        "target_clips": int(y.sum()),
        "code_sha256": card["code_sha256"],
        "H2": {
            "auprc": {
                "expert": binary.average_precision(y, pooled),
                "yamnet": binary.average_precision(y, raw),
                "loudness": binary.average_precision(y, loud),
            },
            "difference_expert_minus_yamnet": asdict(unit_bootstrap(clip_ids, h2)),
        },
        "O1.2": {
            "cllr": binary.cllr(y, llr),
            "min_cllr": binary.min_cllr(y, pooled),
            "target": "Cllr below 1.0",
        },
        "calibration": {"ece": ece, "brier": binary.brier(y, probability), "reliability": diagram},
        "roc_auc": {"expert": binary.roc_auc(y, pooled), "yamnet": binary.roc_auc(y, raw)},
        "groups": {},
    }
    for group in load_labels().sound.target_groups:
        in_group = labels[f"group_{group}"].to_numpy()
        keep = in_group | (y == 0)  # the group's clips against every non-target clip
        report["groups"][group] = {
            "clips": int(in_group.sum()),
            "auprc_expert": binary.average_precision(in_group[keep], pooled[keep]),
            "auprc_yamnet": binary.average_precision(in_group[keep], raw[keep]),
        }
    out = repo / "docs" / "results" / "sound_test_fsd50k.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return report


def main(argv: list[str] | None = None) -> int:
    """Command-line entry point."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("develop", help="train, calibrate and freeze the head")
    commands.add_parser(
        "operating-point", help="threshold for 1 false alarm/hour on TAU validation"
    )
    test_cmd = commands.add_parser("test", help="open the FSD50K evaluation split once")
    test_cmd.add_argument("--opened-by", required=True, help="who opens the evaluation split")
    args = parser.parse_args(argv)
    repo, root = repo_root(), data_root()
    if args.command == "develop":
        develop(root, repo)
    elif args.command == "operating-point":
        print(json.dumps(operating_point(root, repo), indent=2))
    else:
        test(root, repo, opened_by=args.opened_by)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
