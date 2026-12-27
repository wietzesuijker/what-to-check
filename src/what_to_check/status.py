"""Count, per species and map square, who approved the records.

A square is 0.05 by 0.05 degrees, about 3.4 by 5.6 km, the detail the archive publishes.
Run as: python -m what_to_check.status data/obs data/taxa.parquet data/cells.parquet
"""

from __future__ import annotations

import sys
from pathlib import Path

import duckdb
import pandas as pd

from what_to_check.lists import binomial

EXPERT = "status LIKE 'Approved | Expert%'"
AUTOMATIC = "status = 'Approved | Automated'"


def name_table(names: pd.DataFrame, taxa: pd.DataFrame) -> pd.DataFrame:
    """Give each archive name its accepted species. Names the register lacks keep their own."""
    names = names.assign(key=names.name.map(binomial)).dropna(subset=["key"])
    names = names.merge(taxa.rename(columns={"name": "key"}), on="key", how="left")
    names["in_register"] = names.group.notna()
    names["species"] = names.species.fillna(names.key)
    # An unknown species takes the group most common in its family.
    usual = names.dropna(subset=["group"]).groupby("family").group.agg(lambda g: g.mode().iloc[0])
    names["group"] = names.group.fillna(names.family.map(usual)).fillna("other")
    for flag in ("invasive", "exotic"):
        names[flag] = names[flag].eq(True)
    columns = ["name", "species", "group", "in_register", "invasive", "exotic", "red_list", "dutch"]
    return names[[*columns, "shielded"]].drop_duplicates("name")


def connect(obs: Path, taxa: Path, memory: str = "8GB") -> duckdb.DuckDBPyConnection:
    """Open the archive as a view called ``records`` with accepted species and photo counts."""
    db = duckdb.connect()
    db.execute(f"SET memory_limit = '{memory}'; SET temp_directory = '{obs / 'tmp'}'")
    names = db.execute(
        f"SELECT name, any_value(family) AS family FROM '{obs}/occurrence.parquet' GROUP BY name"
    ).df()
    db.register("names_frame", name_table(names, pd.read_parquet(taxa)))
    db.execute("CREATE TABLE names AS SELECT * FROM names_frame")
    db.execute(f"""
        CREATE VIEW records AS
        SELECT o.* EXCLUDE (family, vernacular), n.species, n."group", n.red_list, n.invasive,
          n.exotic, n.in_register, n.dutch, n.shielded, CAST(round(lon * 20) AS INT) AS x,
          CAST(round(lat * 20) AS INT) AS y, coalesce(m.photos, 0) AS photos,
          coalesce(m.open_photo, false) AS open_photo, {EXPERT} AS expert, {AUTOMATIC} AS automatic
        FROM '{obs}/occurrence.parquet' o JOIN names n USING (name)
        LEFT JOIN '{obs}/media.parquet' m USING (id)
        WHERE o.lon IS NOT NULL AND o.lat IS NOT NULL AND o.year IS NOT NULL
    """)
    return db


def write_cells(db: duckdb.DuckDBPyConnection, out: Path, recent_from: int) -> None:
    db.execute(f"""
        COPY (
          SELECT species, any_value("group") AS "group", any_value(red_list) AS red_list,
            any_value(dutch) AS dutch, bool_or(invasive) AS invasive, bool_or(exotic) AS exotic,
            x, y, count(*) FILTER (expert) AS expert,
            count(*) FILTER (automatic AND photos > 0) AS auto_photo,
            count(*) FILTER (automatic AND photos = 0) AS auto_no_photo,
            count(*) FILTER (expert AND year >= {recent_from}) AS expert_recent,
            count(*) FILTER (automatic AND photos > 0 AND year >= {recent_from})
              AS auto_photo_recent,
            count(*) FILTER (automatic AND photos = 0 AND year >= {recent_from})
              AS auto_no_photo_recent,
            min(year) AS first_year, max(year) AS last_year,
            max(year) FILTER (expert) AS last_expert_year
          FROM records GROUP BY species, x, y
        ) TO '{out}' (FORMAT parquet, COMPRESSION zstd)
    """)


if __name__ == "__main__":
    write_cells(connect(Path(sys.argv[1]), Path(sys.argv[2])), Path(sys.argv[3]), 2022)
