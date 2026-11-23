"""Model cards in Markdown (protocol v1, section 12), generated from the frozen JSON cards.

Each card lists what the model is for, its training and validation data with licences (from the
dataset manifest), the frozen files and their digests, and the development results. Test results
are added by the test steps in ``docs/results/``; a card says whether they exist yet.

Usage::

    python -m vigilia.registry.cards
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import yaml

from vigilia.data.paths import repo_root

CARDS: dict[str, dict[str, Any]] = {
    "place_time_v1.json": {
        "title": "Place-and-time expert (M07)",
        "purpose": "Expected target dispatch calls per H3 hexagon in the next 1 or 3 hours (H1)",
        "datasets": ["sf_dispatch_closed", "open_meteo_historical", "openstreetmap"],
        "results": "place_time_test_2025.json",
    },
    "extrasensory_experts_v1.json": {
        "title": "Movement expert and sensor-group experts (M05, M08)",
        "purpose": "Per-label likelihood ratios from phone motion, location and audio (H3, H5)",
        "datasets": ["extrasensory"],
        "results": "extrasensory_test.json",
    },
    "route_v1.json": {
        "title": "Route expert (M06)",
        "purpose": "Chance a departure from the routine corridor starts in 5 or 10 min (H4a, H4b)",
        "datasets": ["geolife", "openstreetmap"],
        "results": "route_test_geolife.json",
    },
    "sound_v1.json": {
        "title": "Sound expert (M04)",
        "purpose": "Frame and clip likelihood ratios for any of the 15 target sounds (H2, v1.1)",
        "datasets": ["fsd50k", "yamnet", "tau_urban_2020_mobile"],
        "results": "sound_test_fsd50k.json",
    },
}


def _datasets(repo: Path) -> dict[str, dict[str, Any]]:
    manifest = yaml.safe_load((repo / "configs" / "datasets.yaml").read_text(encoding="utf-8"))
    return {d["id"]: d for d in manifest["datasets"]}


def _yes_no(value: Any) -> str:
    if isinstance(value, bool):
        return "yes" if value else "no"
    return str(value or "")


def _flatten(value: Any, prefix: str = "") -> list[tuple[str, Any]]:
    if isinstance(value, dict):
        out: list[tuple[str, Any]] = []
        for key, item in value.items():
            out += _flatten(item, f"{prefix}{key}." if prefix or key else "")
        return out
    return [(prefix.rstrip("."), value)]


def render(name: str, card: dict[str, Any], repo: Path) -> str:
    """One model card as Markdown."""
    info = CARDS[name]
    datasets = _datasets(repo)
    lines = [
        f"# {info['title']}",
        "",
        f"**Purpose.** {info['purpose']}.",
        "",
        f"Frozen {card.get('frozen_at', 'not yet')}; "
        f"code SHA-256 `{card.get('code_sha256', '')[:16]}…`.",
        "",
        "## Data and licences",
        "",
        "| Dataset | Owner | Licence | Commercial use | Redistribution |",
        "| --- | --- | --- | --- | --- |",
    ]
    for dataset_id in info["datasets"]:
        d = datasets.get(dataset_id, {})
        lines.append(
            f"| {d.get('name', dataset_id)} | {d.get('owner', '')} | "
            f"[{d.get('licence', '')}]({d.get('licence_url', '')}) | "
            f"{_yes_no(d.get('commercial_use'))} | {_yes_no(d.get('redistribution'))} |"
        )
    lines += ["", "## Development results (validation data only)", ""]
    development = {
        k: v
        for k, v in card.items()
        if k in ("development", "validation", "counts", "d_metres", "stacking", "operating_point")
    }
    lines += ["| Item | Value |", "| --- | --- |"]
    for key, value in _flatten(development):
        if isinstance(value, list):
            value = ", ".join(f"{v:.4g}" if isinstance(v, float) else str(v) for v in value[:8])
        elif isinstance(value, float):
            value = f"{value:.4g}"
        lines.append(f"| `{key}` | {value} |")
    results = repo / "docs" / "results" / info["results"]
    lines += [
        "",
        "## Test results",
        "",
        f"See [{info['results']}](../results/{info['results']})."
        if results.exists()
        else "Not yet: the test split has not been opened (see the test opening log).",
        "",
    ]
    return "\n".join(lines)


def main() -> int:
    """Render every frozen card that exists."""
    repo = repo_root()
    folder = repo / "docs" / "models"
    for name in CARDS:
        source = folder / name
        if source.exists():
            card = json.loads(source.read_text(encoding="utf-8"))
            target = source.with_suffix(".md")
            target.write_text(render(name, card, repo), encoding="utf-8")
            print(target)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
