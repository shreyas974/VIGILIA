"""Synthetic parser fixtures only. Not Karnataka research measurements."""

from pathlib import Path

import pytest

from vigilia.data.karnataka import ingest, parse

CSV = (
    b"Sl No,Districts/Units,IPC/BNS Crimes,SLL Crimes\n"
    b"1,Example A,10,2\n2,Example B,5,3\n,Total,15,5\n"
)


def test_reconciliation_and_provenance(tmp_path: Path) -> None:
    result = parse(CSV, 2025)
    assert result["computed_sums"] == {"ipc_bns": 15, "sll": 5}
    assert result["row_count"] == 2
    assert result["forecast_eligible"] is False
    source = tmp_path / "input.csv"
    source.write_bytes(CSV)
    output = ingest(source, tmp_path / "data", 2025)
    assert output.is_file()
    assert len(list((tmp_path / "data/raw/karnataka_context").glob("*.csv"))) == 1


@pytest.mark.parametrize(
    "raw",
    [
        CSV.replace(b"Total,15", b"Total,99"),
        CSV.replace(b"Example B", b"Example A"),
        CSV.replace(b"10,2", b"unknown,2"),
        b"name,value\na,2",
    ],
)
def test_invalid_data_is_not_published(raw: bytes) -> None:
    with pytest.raises(ValueError):
        parse(raw, 2025)
