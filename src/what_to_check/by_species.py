"""Count, per species name on GBIF, how many Dutch records were approved automatically.

GBIF files the records of some names under another name. A name in the archive therefore moves to
the species that more than half of its records had in GBIF's snapshot of October 2025. The other
names keep their own. A name that any snapshot had mostly under a vulnerable species is left
out.
Run as: python -m what_to_check.by_species data results/approval_by_species.csv
"""

from __future__ import annotations

import sys
from pathlib import Path

import duckdb
import pandas as pd

from what_to_check.lists import binomial
from what_to_check.status import AUTOMATIC, EXPERT, connect

# A name with 6,735 records went to another bird on the one record the snapshot had of it.
MIN_COVER = 0.005
# These only share a Dutch name with another species on the NDFF list.
NOT_LISTED = {"Humulus lupulus", "Pandemis cinnamomeana"}
GROUPS = r"^Fung(?:us|i) |[ -](?:sl|sensu lato|incl|spec|complex|group|groep|gr)\b"


def write(db: duckdb.DuckDBPyConnection, data: Path, out: Path) -> None:
    names = db.sql("SELECT * FROM names").df()
    names["own"] = names.name.map(binomial)
    # The list can know a species by another scientific name, but the Dutch name is then the same.
    listed = pd.read_csv(data / "lists/lks.csv", dtype=str).nederlandse_naam.dropna()
    same = names.dutch.str.lower().isin(listed.str.strip().str.lower())
    names.loc[same & ~names.own.isin(NOT_LISTED), "shielded"] = "name"
    names = names[names.own.notna() & ~names.name.str.contains(GROUPS)]
    db.register("named", names)
    placed = " UNION ALL ".join(
        f"""
          SELECT {year} AS year, n.own, s.species, count(*) AS n
          FROM '{data}/snapshot{year}.parquet' s JOIN '{data}/obs/occurrence.parquet' o USING (id)
          JOIN named n ON n.name = o.name GROUP BY ALL"""
        for year in (2022, 2023, 2025)
    )
    db.execute(f"""
        CREATE TABLE placed AS
        FROM ({placed}) QUALIFY n > sum(n) OVER (PARTITION BY year, own) / 2
    """)
    db.execute(f"""
        CREATE TABLE vulnerable AS
        SELECT unnest([name, species]) AS species FROM '{data}/taxa.parquet'
        WHERE shielded IS NOT NULL UNION SELECT own FROM named WHERE shielded IS NOT NULL
    """)
    db.execute(f"""
        CREATE TABLE filed AS
        WITH archive AS (
          SELECT n.own, count(*) AS records
          FROM '{data}/obs/occurrence.parquet' o JOIN named n USING (name) GROUP BY ALL
        )
        SELECT own, species FROM placed JOIN archive USING (own)
        WHERE year = 2025 AND species LIKE '% %' AND n >= {MIN_COVER} * records
    """)
    db.execute(f"""
        CREATE TABLE totals AS
        SELECT coalesce(f.species, n.own) AS species, n.own,
          any_value(n.dutch) AS dutch, any_value(n."group") AS "group",
          n.own IN (
            FROM vulnerable UNION SELECT own FROM placed SEMI JOIN vulnerable USING (species)
          ) AS shielded, count(*) AS records,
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
            arg_max(dutch, (own = species, records)) AS dutch_name,
            arg_max("group", (own = species, records)) AS "group",
            sum(expert) AS expert, sum(automatic) AS automatic,
            round(sum(automatic) / sum(expert + automatic), 4) AS share_automatic,
            sum(expert_photo) AS expert_photo, sum(automatic_photo) AS automatic_photo,
            round(sum(automatic_photo) / nullif(sum(expert_photo + automatic_photo), 0), 4)
              AS share_automatic_photo
          FROM totals GROUP BY species
          HAVING NOT bool_or(shielded) ORDER BY species
        ) TO '{out}' (HEADER)
    """)


if __name__ == "__main__":
    folder = Path(sys.argv[1])
    write(connect(folder / "obs", folder / "taxa.parquet"), folder, Path(sys.argv[2]))
