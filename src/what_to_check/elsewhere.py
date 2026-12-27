"""Count Dutch records from every other GBIF dataset per species and 0.05 degree square.

Reads GBIF's free monthly snapshot on Amazon S3 without storing it. A record elsewhere is
supporting evidence, not proof: people can post one sighting on two platforms.

Run as: python -m what_to_check.elsewhere 2026-12-01 data/elsewhere.parquet
"""

from __future__ import annotations

import json
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from functools import partial
from pathlib import Path

import duckdb
import pandas as pd

BUCKET = "https://gbif-open-data-eu-central-1.s3.eu-central-1.amazonaws.com/occurrence"
OBSERVATION_ORG = "8a863029-f435-446a-821e-275f4f641165"
# Pl@ntNet's automatic names are image recognition too, so they cannot support it.
PLANTNET_AUTOMATIC = "14d5676a-2c54-4f94-9023-1e8dcd822aa0"
# A less precise record cannot be placed in a square.
MAX_UNCERTAINTY = 5000
WORKERS = 24
RETRIES = 6

COUNT = f"""
    SELECT species, datasetkey AS dataset, basisofrecord AS basis,
      floor(decimallongitude * 20 + 1e-6)::INT AS x, floor(decimallatitude * 20 + 1e-6)::INT AS y,
      count(*) AS n, min(year) AS first_year, max(year) AS last_year
    FROM read_parquet(?)
    WHERE countrycode = 'NL' AND datasetkey NOT IN ('{OBSERVATION_ORG}', '{PLANTNET_AUTOMATIC}')
      AND species IS NOT NULL AND occurrencestatus IN ('PRESENT', 'DETECTED')
      AND basisofrecord NOT IN ('FOSSIL_SPECIMEN', 'LIVING_SPECIMEN')
      AND decimallatitude IS NOT NULL AND decimallongitude IS NOT NULL
      AND coalesce(coordinateuncertaintyinmeters, 0) <= {MAX_UNCERTAINTY}
    GROUP BY ALL
"""


def connect() -> duckdb.DuckDBPyConnection:
    db = duckdb.connect()
    db.execute("INSTALL httpfs; LOAD httpfs; SET threads = 1")
    return db


def count_file(db: duckdb.DuckDBPyConnection, url: str) -> pd.DataFrame:
    for attempt in range(RETRIES):
        try:
            return db.cursor().execute(COUNT, [url]).df()
        except (duckdb.HTTPException, duckdb.IOException):
            if attempt == RETRIES - 1:
                raise
            time.sleep(2**attempt)
    raise AssertionError("unreachable")


def combine(parts: list[pd.DataFrame]) -> pd.DataFrame:
    """One row per species, dataset, kind of record and square."""
    return (
        pd.concat(parts, ignore_index=True)
        .groupby(["species", "dataset", "basis", "x", "y"], as_index=False)
        .agg(n=("n", "sum"), first_year=("first_year", "min"), last_year=("last_year", "max"))
    )


def title(dataset: str) -> str:
    with urllib.request.urlopen(f"https://api.gbif.org/v1/dataset/{dataset}", timeout=60) as reply:
        return json.load(reply)["title"]


def main(month: str, out: Path) -> None:
    db = connect()
    root = f"{BUCKET}/{month}/occurrence.parquet"
    # The files are numbered without gaps, so the first missing one ends the snapshot.
    low, high = 1, 1 << 17
    while high - low > 1:
        middle = (low + high) // 2
        try:
            db.execute("SELECT 1 FROM parquet_file_metadata(?)", [f"{root}/{middle:06d}"])
            low = middle
        except duckdb.HTTPException as error:
            if error.status_code != 404:
                raise
            high = middle
    urls = [f"{root}/{i:06d}" for i in range(1, low + 1)]
    with ThreadPoolExecutor(WORKERS) as pool:
        parts = [p for p in pool.map(partial(count_file, db), urls) if len(p)]
    if not parts:
        raise ValueError("no Dutch records found, the snapshot may have changed its codes")
    found = combine(parts)
    found.to_parquet(out, index=False)
    keys = found.groupby("dataset", as_index=False).n.sum()
    with ThreadPoolExecutor(4) as pool:
        keys["title"] = list(pool.map(title, keys.dataset))
    keys.to_parquet(out.with_name("datasets.parquet"), index=False)
    print(len(urls), "files;", int(found.n.sum()), "records;", len(found), "rows")


if __name__ == "__main__":
    main(sys.argv[1], Path(sys.argv[2]))
