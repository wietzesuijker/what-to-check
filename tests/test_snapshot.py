import duckdb
import pyarrow.parquet as pq
import pytest

from what_to_check import snapshot
from what_to_check.elsewhere import OBSERVATION_ORG

ROWS = [
    ("https://observation.org/observation/12", "NL", OBSERVATION_ORG, ["StillImage"]),
    ("https://observation.org/observation/13/", "NL", OBSERVATION_ORG, []),
    ("https://observation.org/observation/14", "BE", OBSERVATION_ORG, []),
    ("https://example.org/15", "NL", "other", []),
]


def run(tmp_path, monkeypatch, rows, country="NL"):
    part, out = tmp_path / "part", tmp_path / "out.parquet"
    db = duckdb.connect()
    db.execute("CREATE TABLE t (occurrenceid TEXT, countrycode TEXT, datasetkey TEXT, m TEXT[])")
    db.executemany("INSERT INTO t VALUES (?, ?, ?, ?)", rows)
    db.execute(f"""COPY (SELECT * EXCLUDE m, m AS mediatype, 'Aa bb' AS species,
        'Aa bb L.' AS verbatimscientificname, 2020 AS year FROM t) TO '{part}' (FORMAT parquet)""")
    monkeypatch.setattr(snapshot, "connect", lambda: db)
    monkeypatch.setattr(snapshot, "snapshot_files", lambda db, month: [str(part)])
    snapshot.main("2023-10-01", out, country)
    return pq.read_table(out).to_pylist()


def test_keeps_the_supplied_name_of_dutch_observation_org_records(tmp_path, monkeypatch):
    got = run(tmp_path, monkeypatch, ROWS)
    assert [(r["id"], r["name"], r["photo"]) for r in got] == [
        (12, "Aa bb L.", True),
        (13, "Aa bb L.", False),
    ]


def test_can_read_another_country(tmp_path, monkeypatch):
    assert [r["id"] for r in run(tmp_path, monkeypatch, ROWS, "BE")] == [14]


def test_a_month_without_the_dataset_is_an_error(tmp_path, monkeypatch):
    with pytest.raises(ValueError, match="no records found for NL"):
        run(tmp_path, monkeypatch, ROWS[2:])
