"""Which species does the archive use for a name of GBIF, such as Lysimachia maritima?

Other sources carry GBIF's name. A record of Observation.org that is in both GBIF's snapshot and the
archive has both names, so the shared records tell which ones belong together. They also decide for
a name the register knows: GBIF files Eristalis horticola under Cheilosia morio.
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
          WITH used AS (SELECT DISTINCT species FROM '{data}/elsewhere.parquet'),
          pairs AS (SELECT s.species AS gbif, r.species, count(*) AS n
            FROM '{data}/snapshot2025.parquet' s SEMI JOIN used USING (species)
            JOIN records r USING (id) WHERE r.species IS NOT NULL GROUP BY ALL)
          SELECT gbif, species, n FROM pairs
          QUALIFY n >= {MIN_RECORDS} AND n >= {MIN_SHARE} * sum(n) OVER (PARTITION BY gbif)
          ORDER BY gbif
        ) TO '{data}/names.parquet' (FORMAT parquet)
    """)


def view_elsewhere(db: duckdb.DuckDBPyConnection, data: Path) -> None:
    """The records of the other sources under the archive's species names.

    A name that is missing from the register can still be a species of its own in the archive, so a
    translated record counts under both names.
    """
    db.execute(f"""
        CREATE OR REPLACE TEMP VIEW elsewhere AS
        WITH taxa AS (SELECT name, any_value(species) AS accepted
          FROM '{data}/taxa.parquet' GROUP BY name)
        SELECT e.* REPLACE (coalesce(n.species, accepted, e.species) AS species)
        FROM '{data}/elsewhere.parquet' e LEFT JOIN taxa ON taxa.name = e.species
        LEFT JOIN '{data}/names.parquet' n ON n.gbif = e.species
        UNION ALL FROM '{data}/elsewhere.parquet' SEMI JOIN (
          SELECT gbif AS species FROM '{data}/names.parquet'
          WHERE gbif NOT IN (SELECT name FROM '{data}/taxa.parquet')) USING (species)
    """)


if __name__ == "__main__":
    folder = Path(sys.argv[1])
    write_names(connect(folder / "obs", folder / "taxa.parquet"), folder)
