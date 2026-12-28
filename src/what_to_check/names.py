"""Which of our species names belongs to a name that only GBIF uses, such as Lysimachia maritima?

Other sources carry GBIF's name. A record of Observation.org that is in both GBIF's snapshot and our
archive has both names, so the shared records tell which ones belong together.
Run as: python -m what_to_check.names data
"""

from __future__ import annotations

import sys
from pathlib import Path

import duckdb

from what_to_check.status import connect

MIN_RECORDS = 20
MIN_SHARE = 0.95


def write_names(db: duckdb.DuckDBPyConnection, data: Path) -> None:
    db.execute(f"""
        COPY (
          WITH unknown AS (SELECT DISTINCT species FROM '{data}/elsewhere.parquet'
            WHERE species NOT IN (SELECT name FROM '{data}/taxa.parquet')),
          pairs AS (SELECT s.species AS gbif, r.species, count(*) AS n
            FROM '{data}/snapshot2025.parquet' s SEMI JOIN unknown USING (species)
            JOIN records r USING (id) WHERE r.species IS NOT NULL GROUP BY ALL)
          SELECT gbif, species, n FROM pairs
          QUALIFY n >= {MIN_RECORDS} AND n >= {MIN_SHARE} * sum(n) OVER (PARTITION BY gbif)
          ORDER BY gbif
        ) TO '{data}/names.parquet' (FORMAT parquet)
    """)


def view_elsewhere(db: duckdb.DuckDBPyConnection, data: Path) -> None:
    """The records of the other sources under our own species names.

    A name that is missing from the register can still be a species of its own in our archive, so a
    translated record counts under both names.
    """
    db.execute(f"""
        CREATE OR REPLACE TEMP VIEW elsewhere AS
        WITH taxa AS (SELECT name, any_value(species) AS accepted
          FROM '{data}/taxa.parquet' GROUP BY name)
        SELECT e.* REPLACE (coalesce(accepted, n.species, e.species) AS species)
        FROM '{data}/elsewhere.parquet' e LEFT JOIN taxa ON taxa.name = e.species
        LEFT JOIN '{data}/names.parquet' n ON n.gbif = e.species
        UNION ALL FROM '{data}/elsewhere.parquet' SEMI JOIN (
          SELECT gbif AS species FROM '{data}/names.parquet') USING (species)
    """)


if __name__ == "__main__":
    folder = Path(sys.argv[1])
    write_names(connect(folder / "obs", folder / "taxa.parquet"), folder)
