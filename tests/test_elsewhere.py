import duckdb
import pandas as pd

from what_to_check import elsewhere

FIELDS = (
    "species, datasetkey, basisofrecord, decimallongitude, decimallatitude, year, countrycode,"
    " occurrencestatus, coordinateuncertaintyinmeters"
)


def test_counts_only_usable_dutch_records_from_other_datasets(tmp_path):
    good = ("Aa bb", "d", "HUMAN_OBSERVATION", 5.05, 52.01, 2020, "NL", "PRESENT", None)
    detected = (*good[:7], "DETECTED", None)
    bad = [
        (*good[:1], elsewhere.OBSERVATION_ORG, *good[2:]),
        (*good[:1], elsewhere.PLANTNET_AUTOMATIC, *good[2:]),
        (*good[:1], elsewhere.DEAD_BIRDS, *good[2:]),
        (*good[:2], "FOSSIL_SPECIMEN", *good[3:]),
        (*good[:6], "BE", *good[7:]),
        (*good[:7], "ABSENT", None),
        (*good[:8], 10_000),
    ]
    path = tmp_path / "part"
    db = duckdb.connect()
    db.execute(
        "CREATE TABLE t (a TEXT,b TEXT,c TEXT,d DOUBLE,e DOUBLE,f INT,g TEXT,h TEXT,i DOUBLE)"
    )
    db.executemany("INSERT INTO t VALUES (?,?,?,?,?,?,?,?,?)", [good, detected, *bad])
    db.execute(f"COPY (SELECT * FROM t AS t({FIELDS})) TO '{path}' (FORMAT parquet)")
    got = elsewhere.read_file(db, elsewhere.COUNT, str(path))
    assert got.values.tolist() == [["Aa bb", "d", "HUMAN_OBSERVATION", 101, 1040, 2, 2020, 2020]]


def test_combine_adds_counts_across_files():
    row = {"species": "a", "dataset": "d", "basis": "b", "x": 1, "y": 2}
    parts = [
        pd.DataFrame([{**row, "n": 2, "first_year": 2001, "last_year": 2005}]),
        pd.DataFrame([{**row, "n": 3, "first_year": 1990, "last_year": 2002}]),
    ]
    assert elsewhere.combine(parts)[["n", "first_year", "last_year"]].values.tolist() == [
        [5, 1990, 2005]
    ]
