"""Render the licence register (Markdown) from the dataset manifest.

The register in ``docs/data/licence_register.md`` is generated, never edited by hand, so it can
never disagree with ``configs/datasets.yaml``.

Usage::

    python -m vigilia.registry.render                      # print to stdout
    python -m vigilia.registry.render --write PATH         # write the file
    python -m vigilia.registry.render --check PATH         # exit 1 if PATH is out of date
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from vigilia.registry.manifest import Dataset, Manifest, load_manifest


def _yes_no(value: bool | None) -> str:
    if value is None:
        return "to confirm"
    return "yes" if value else "no"


def _cell(text: str) -> str:
    return text.replace("|", "\\|").replace("\n", " ").strip()


def _row(dataset: Dataset) -> str:
    licence = (
        f"[{dataset.licence}]({dataset.licence_url})" if dataset.licence_url else dataset.licence
    )
    cells = [
        f"[{_cell(dataset.name)}]({dataset.url})",
        _cell(dataset.owner),
        _cell(licence),
        dataset.access.value,
        _yes_no(dataset.commercial_use),
        _yes_no(dataset.redistribution),
        ", ".join(dataset.roles),
        dataset.status.value.replace("_", " "),
        dataset.verified_on.isoformat(),
    ]
    return "| " + " | ".join(cells) + " |"


def render(manifest: Manifest) -> str:
    """Return the full Markdown licence register for ``manifest``."""
    unconfirmed = manifest.unconfirmed()
    research_only = [d for d in manifest.datasets if d.research_only]
    lines = [
        "# Licence register",
        "",
        "Generated from `configs/datasets.yaml` by `python -m vigilia.registry.render`. "
        "Do not edit by hand.",
        "",
        f"**{len(manifest.datasets)} entries; {len(unconfirmed)} still have terms or access to "
        f"confirm; {len(research_only)} are research-only (no commercial use).**",
        "",
        "| Dataset | Owner | Licence | Access | Commercial use | Redistribution | Roles "
        "| Status | Terms checked |",
        "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
        *(_row(d) for d in manifest.datasets),
        "",
        "## Citations required",
        "",
        *(f"- **{_cell(d.name)}**: {_cell(d.citation)}" for d in manifest.datasets if d.citation),
        "",
        "## Notes",
        "",
        *(f"- **{_cell(d.name)}**: {_cell(d.notes)}" for d in manifest.datasets if d.notes),
        "",
    ]
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    """Command-line entry point."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--write", type=Path, help="write the register to this path")
    group.add_argument("--check", type=Path, help="fail if this file is not up to date")
    parser.add_argument("--manifest", type=Path, default=None, help="manifest path override")
    args = parser.parse_args(argv)

    text = render(load_manifest(args.manifest))
    if args.write:
        args.write.parent.mkdir(parents=True, exist_ok=True)
        args.write.write_text(text, encoding="utf-8")
        return 0
    if args.check:
        current = args.check.read_text(encoding="utf-8") if args.check.is_file() else ""
        if current != text:
            print(
                f"{args.check} is out of date; run: "
                f"python -m vigilia.registry.render --write {args.check}",
                file=sys.stderr,
            )
            return 1
        return 0
    sys.stdout.write(text)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
