"""Find automatically approved photo records that are unusual for their species, with reasons.

A record is compared with the records of the same species that an expert approved: how far away
is the nearest one, and does the species occur at this time of year? Species whose locations are
shielded in open data are left out, so nothing made from these candidates points to a find.
Run as: python -m what_to_check.risk data/obs data/taxa.parquet data/cells.parquet \
    data/candidates.parquet
"""

from __future__ import annotations

import sys
from pathlib import Path

import duckdb
import numpy as np
import pandas as pd
from scipy.spatial import cKDTree

from what_to_check.status import connect

# Size of a 0.05 degree square at 52.2 degrees north, in km (east-west, north-south).
SQUARE_KM = (3.41, 5.56)
SEASON_DAYS = 21
# Below this many expert-approved records with a date, the season of a species is not known.
MIN_SEASON = 50


def nearest_expert(cells: pd.DataFrame) -> pd.DataFrame:
    """Distance from each square without expert approval to the nearest one that has it."""
    parts = []
    for _, group in cells.groupby("species", sort=False):
        known = group.expert > 0
        lone = group.loc[~known, ["species", "x", "y"]].copy()
        if lone.empty:
            continue
        if known.any():
            here, there = lone[["x", "y"]].to_numpy(), group.loc[known, ["x", "y"]].to_numpy()
            lone["squares"] = cKDTree(there).query(here, p=np.inf)[0]
            lone["km"] = cKDTree(there * SQUARE_KM).query(here * SQUARE_KM)[0]
        else:
            lone["squares"], lone["km"] = np.inf, np.inf
        parts.append(lone)
    empty = pd.DataFrame(columns=["species", "x", "y", "squares", "km"])
    return pd.concat(parts, ignore_index=True) if parts else empty


def write_candidates(db: duckdb.DuckDBPyConnection, cells: Path, out: Path) -> None:
    lone = nearest_expert(db.sql(f"SELECT species, x, y, expert FROM '{cells}'").df())
    db.register("lone_frame", lone)
    db.execute("CREATE OR REPLACE TABLE lone AS SELECT * FROM lone_frame")
    db.execute("""
        CREATE OR REPLACE TABLE season AS
        SELECT species, day_start AS day, count(*) AS n FROM records
        WHERE expert AND day_start = day_end GROUP BY ALL
    """)
    db.execute(
        "CREATE OR REPLACE TABLE known AS SELECT species, sum(n) AS n FROM season GROUP BY 1"
    )
    # Days wrap around the year, so 1 January is one day after 31 December.
    db.execute(f"""
        CREATE OR REPLACE TABLE near_day AS
        SELECT species, (day - 1 + shift + 366) % 366 + 1 AS day, sum(n) AS n
        FROM season, range(-{SEASON_DAYS}, {SEASON_DAYS} + 1) s(shift) GROUP BY ALL
    """)
    db.execute(f"""
        COPY (
          SELECT r.id, r.species, r.dutch, r."group", r.red_list, r.invasive, r.x, r.y, r.province,
            r.year, r.month, r.day_start AS day, r.photos,
            coalesce(l.squares, 0) AS squares, coalesce(l.km, 0) AS km,
            coalesce(k.n, 0)::INT AS known, coalesce(d.n, 0)::INT AS near_day,
            coalesce(l.squares, 0) >= 2 AS far,
            coalesce(k.n, 0) >= {MIN_SEASON} AND r.day_start = r.day_end
              AND coalesce(d.n, 0) = 0 AS off_season,
            -- A threatened species that no expert approved in this square yet.
            r.red_list IS NOT NULL AND coalesce(l.squares, 0) >= 1 AS gap
          FROM records r LEFT JOIN lone l USING (species, x, y)
          LEFT JOIN known k USING (species)
          LEFT JOIN near_day d ON d.species = r.species AND d.day = r.day_start
          WHERE r.automatic AND r.photos > 0 AND r.shielded IS NULL
        ) TO '{out}' (FORMAT parquet, COMPRESSION zstd)
    """)


if __name__ == "__main__":
    obs, taxa, cells, out = map(Path, sys.argv[1:5])
    write_candidates(connect(obs, taxa), cells, out)
