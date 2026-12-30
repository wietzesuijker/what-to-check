"""Count, per species name on GBIF, how many Dutch records were approved automatically.

GBIF files the records of some names under another name. Each name in the archive therefore goes
to the species GBIF gave most of its records in the snapshot of October 2025. Names GBIF did not
place keep their own.
Run as: python -m what_to_check.by_species data results/approval_by_species.csv
"""

from __future__ import annotations

import sys
from pathlib import Path

import duckdb

from what_to_check.lists import binomial
from what_to_check.status import AUTOMATIC, EXPERT, connect


def write(db: duckdb.DuckDBPyConnection, data: Path, out: Path) -> None:
    names = db.sql("SELECT * FROM names").df()
    names["own"] = names.name.map(binomial)
    # A "-group" holds several species.
    names = names[~names.own.str.endswith("-group")]
    db.register("named", names)
    db.execute(f"""
        CREATE TABLE filed AS
        SELECT own, arg_max(species, (n, species)) AS species FROM (
          SELECT n.own, s.species, count(*) AS n
          FROM '{data}/snapshot2025.parquet' s JOIN '{data}/obs/occurrence.parquet' o USING (id)
          JOIN named n ON n.name = o.name WHERE s.species IS NOT NULL GROUP BY ALL
        ) GROUP BY own
    """)
    db.execute(f"""
        CREATE TABLE totals AS
        SELECT coalesce(f.species, n.own) AS species, n.own,
          any_value(n.dutch) AS dutch, any_value(n."group") AS "group",
          bool_or(n.shielded IS NOT NULL) AS shielded, count(*) AS records,
          count(*) FILTER ({EXPERT}) AS expert, count(*) FILTER ({AUTOMATIC}) AS automatic,
          count(*) FILTER ({EXPERT} AND m.photos > 0) AS expert_photo,
          count(*) FILTER ({AUTOMATIC} AND m.photos > 0) AS automatic_photo
        FROM '{data}/obs/occurrence.parquet' o JOIN named n USING (name)
        LEFT JOIN '{data}/obs/media.parquet' m USING (id) LEFT JOIN filed f USING (own)
        GROUP BY ALL
    """)
    db.execute(f"""
        COPY (
          SELECT species, string_agg(own, '; ' ORDER BY own) FILTER (own != species)
              AS other_archive_names,
            arg_max(dutch, records) AS dutch_name, arg_max("group", records) AS "group",
            sum(expert) AS expert, sum(automatic) AS automatic,
            round(sum(automatic) / sum(expert + automatic), 4) AS share_automatic,
            sum(expert_photo) AS expert_photo, sum(automatic_photo) AS automatic_photo,
            round(sum(automatic_photo) / nullif(sum(expert_photo + automatic_photo), 0), 4)
              AS share_automatic_photo
          FROM totals GROUP BY species
          HAVING NOT bool_or(shielded) AND species NOT IN (
            SELECT unnest([name, species]) FROM '{data}/taxa.parquet' WHERE shielded IS NOT NULL
          ) ORDER BY species
        ) TO '{out}' (HEADER)
    """)


if __name__ == "__main__":
    folder = Path(sys.argv[1])
    write(connect(folder / "obs", folder / "taxa.parquet"), folder, Path(sys.argv[2]))
