"""Where a species rested on automatic approvals without a photo, did a photo bring an expert?

A place is a species in a square whose records of earlier years were all approved automatically and
without a photo. Places that got a photo in a year are set against places that only got records
without one, on the records of that year. The archive holds approved records only, so photos that
were refused or still wait are missing. The comparison does not show a cause.
Run as: python -m what_to_check.revisit data
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import duckdb
import numpy as np
import pandas as pd

from what_to_check.status import connect

YEARS = range(2019, 2026)
MIN_PLACES = 100
DRAWS = 1000


def places(db: duckdb.DuckDBPyConnection, year: int) -> pd.DataFrame:
    """One row per place seen that year: whether it got a photo and an expert's approval."""
    return db.execute(
        """
        WITH seen AS (SELECT DISTINCT species, x, y FROM records
          WHERE year = $year AND shielded IS NULL AND species IS NOT NULL AND x IS NOT NULL),
        base AS (SELECT species, x, y FROM records SEMI JOIN seen USING (species, x, y)
          WHERE year < $year GROUP BY ALL
          HAVING bool_and(coalesce(automatic, false) AND photos = 0))
        SELECT species, any_value("group") AS "group",
          any_value(red_list) IS NOT NULL OR coalesce(any_value(invasive), false) AS listed,
          bool_or(photos > 0) AS photo, coalesce(bool_or(expert), false) AS reviewed,
          coalesce(bool_or(expert) FILTER (photos > 0), false) AS photo_reviewed,
          arg_min(observer, id) FILTER (photos > 0) AS observer
        FROM records SEMI JOIN base USING (species, x, y)
        WHERE year = $year GROUP BY species, x, y ORDER BY species, x, y
        """,
        {"year": year},
    ).df()


def share(found: pd.DataFrame, seed: int = 1) -> list[float]:
    """Number of places, share reviewed and its 95% interval over species and observers."""
    if found.empty:
        return [0, 0.0, 0.0, 0.0]
    rng = np.random.default_rng(seed)
    codes = [pd.factorize(found[key], use_na_sentinel=False)[0] for key in ("species", "observer")]
    reviewed = found.reviewed.to_numpy(float)
    draws = []
    for _ in range(DRAWS):
        weight = np.ones(len(found))
        for code in codes:
            n = code.max() + 1
            weight *= rng.multinomial(n, np.full(n, 1 / n))[code]
        if weight.sum():
            draws.append(weight @ reviewed / weight.sum())
    return [len(found), float(reviewed.mean()), *map(float, np.percentile(draws, [2.5, 97.5]))]


def same_species(photo: pd.DataFrame, plain: pd.DataFrame) -> list[float]:
    """Share reviewed with and without a photo, each species counted by its places with one."""
    both = pd.concat(
        [photo.groupby("species").reviewed.agg(["mean", "size"])]
        + [plain.groupby("species").reviewed.mean().rename("plain")],
        axis=1,
        join="inner",
    )
    if both.empty:
        return [0, 0.0, 0.0]
    return [
        len(both),
        *(float(np.average(both[c], weights=both["size"])) for c in ("mean", "plain")),
    ]


def summarise(found: pd.DataFrame) -> dict:
    photo, plain = found[found.photo], found[~found.photo]
    return {
        "photo": share(photo),
        "itself": float(photo.photo_reviewed.mean()) if len(photo) else 0.0,
        "plain": [len(plain), float(plain.reviewed.mean()) if len(plain) else 0.0],
        "same": same_species(photo, plain),
        "listed": share(photo[photo.listed]),
        "groups": {
            name: share(part) for name, part in photo.groupby("group") if len(part) >= MIN_PLACES
        },
    }


if __name__ == "__main__":
    data = Path(sys.argv[1])
    result = {}
    for year in YEARS:
        # One connection for all years, or one that uses every core, runs out of memory.
        with connect(data / "obs", data / "taxa.parquet") as db:
            db.execute("SET threads = 4")
            result[year] = summarise(places(db, year))
        print(year, json.dumps(result[year]), flush=True)
    (data / "revisit.json").write_text(json.dumps(result))
