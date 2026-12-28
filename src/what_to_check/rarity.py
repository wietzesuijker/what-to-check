"""Does the rarity class of a species change if every automatic approval is left out?

Usage: python -m what_to_check.rarity data
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import duckdb
import numpy as np

from what_to_check.status import connect

# Upper limits of the first classes as a share of the squares (Dutch Red List of dragonflies, 2024).
LIMITS = (0.01, 0.05)
# Common starts lower for small animals and fungi, which take up less room.
COMMON, COMMON_SMALL = 0.25, 0.125
LARGE = ("plants", "mosses", "birds", "mammals", "reptiles", "amphibians", "fish")
LAST = 2026
WINDOWS = [(LAST - n + 1, LAST) for n in (10, 5, 3)] + [(year, year) for year in range(2017, 2027)]
DRAWS = 20


def classes(squares: np.ndarray, small: np.ndarray, total: int) -> np.ndarray:
    """0 for no square, then 1 (very rare) to 4 (common)."""
    share = squares / total
    common = np.where(small, COMMON_SMALL, COMMON)
    return (squares > 0) + sum((share >= limit).astype(int) for limit in (*LIMITS, common))


def window(db: duckdb.DuckDBPyConnection, first: int, last: int, total: int) -> dict:
    """Species that can fall a class, and those that do without automatic approvals."""
    rows = db.execute(
        """SELECT species, any_value("group") NOT IN (SELECT unnest(?)) AS small,
            sum(expert) AS expert, sum(n) AS n FROM years WHERE year BETWEEN ? AND ?
          GROUP BY species, x, y ORDER BY species, x, y""",
        [list(LARGE), first, last],
    ).df()
    _, start, index = np.unique(rows.species, return_index=True, return_inverse=True)
    small = rows.small.to_numpy()[start]
    expert, n = rows.expert.to_numpy(float), rows.n.to_numpy(int)

    def count(kept: np.ndarray) -> np.ndarray:
        return np.bincount(index, kept, len(start)).astype(int)

    full = classes(count(n > 0), small, total)
    fall = classes(count(expert > 0), small, total) < full
    share = (np.bincount(index, expert) / np.bincount(index, n))[index]
    rng = np.random.default_rng(1)
    chance = [classes(count(rng.binomial(n, share) > 0), small, total) < full for _ in range(DRAWS)]
    able = full > 1
    return {
        "first": first,
        "last": last,
        "species": int(able.sum()),
        "fall": int((fall & able).sum()),
        "chance": round(float(np.mean([(c & able).sum() for c in chance])), 1),
        "rarest": int((full == 1).sum()),
        "gone": int((fall & (full == 1)).sum()),
    }


def result(db: duckdb.DuckDBPyConnection) -> dict:
    db.execute("""CREATE TEMP TABLE land AS SELECT x, y FROM records
        GROUP BY x, y HAVING mode(province) IS NOT NULL""")
    db.execute(
        """CREATE TEMP TABLE years AS SELECT species, any_value("group") AS "group", x, y, year,
            count(*) FILTER (expert) AS expert, count(*) AS n
          FROM records JOIN land USING (x, y)
          WHERE year BETWEEN ? AND ? AND (expert OR automatic) AND in_register
            AND shielded IS NULL AND NOT coalesce(exotic, false)
          GROUP BY species, x, y, year""",
        [min(first for first, _ in WINDOWS), LAST],
    )
    total = db.sql("SELECT count(*) FROM land").fetchall()[0][0]
    return {"squares": total, "windows": [window(db, *w, total) for w in WINDOWS]}


if __name__ == "__main__":
    data = Path(sys.argv[1])
    db = connect(data / "obs", data / "taxa.parquet", memory="8GB")
    db.execute("SET threads = 4")
    found = result(db)
    (data / "rarity.json").write_text(json.dumps(found))
    print(json.dumps(found, indent=1))
