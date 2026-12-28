"""Read the Dutch Observation.org records as GBIF published them in an earlier month.

GBIF keeps every monthly snapshot on Amazon S3, so it shows which name a record had then.
Run as: python -m what_to_check.snapshot 2023-10-01 data/snapshot2023.parquet
"""

from __future__ import annotations

import sys
from concurrent.futures import ThreadPoolExecutor
from functools import partial
from pathlib import Path

import pyarrow as pa
import pyarrow.parquet as pq

from what_to_check.elsewhere import OBSERVATION_ORG, WORKERS, connect, read_file, snapshot_files

RECORDS = f"""
    SELECT regexp_extract(occurrenceid, '(\\d+)/?$', 1)::BIGINT AS id, species,
      verbatimscientificname AS name, year::SMALLINT AS year,
      list_contains(mediatype, 'StillImage') AS photo
    FROM read_parquet(?)
    WHERE countrycode = '{{country}}' AND datasetkey = '{OBSERVATION_ORG}'
"""
SCHEMA = pa.schema(
    [
        ("id", pa.int64()),
        ("species", pa.string()),
        ("name", pa.string()),
        ("year", pa.int16()),
        ("photo", pa.bool_()),
    ]
)


def main(month: str, out: Path, country: str = "NL") -> None:
    db = connect()
    urls = snapshot_files(db, month)
    rows = 0
    with ThreadPoolExecutor(WORKERS) as pool, pq.ParquetWriter(out, SCHEMA) as writer:
        for part in pool.map(partial(read_file, db, RECORDS.format(country=country)), urls):
            if len(part):
                writer.write_table(pa.Table.from_pandas(part, SCHEMA, preserve_index=False))
                rows += len(part)
    if not rows:
        raise ValueError(f"no records found for {country}, the snapshot may have changed its codes")
    print(len(urls), "files;", rows, "records")


if __name__ == "__main__":
    main(sys.argv[1], Path(sys.argv[2]))
