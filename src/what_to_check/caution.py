"""Are finds far from where a species was known less often marked as approved automatically?

A photo find is far if no record of an earlier year lies within RING squares. The automatic share
among far finds is set against the same species' other photo finds of that year. The archive holds
approved records with their latest status, so refusals and later changes of status stay unseen.
Run as: python -m what_to_check.caution data
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import duckdb
import numpy as np

from what_to_check.status import connect

YEARS = (2023, 2024, 2025, 2026)
RING = 3
# Species with fewer earlier expert approvals have no known range to be far from.
MIN_KNOWN = 50
MIN_NEAR = 10
DRAWS = 1000


def counts(db: duckdb.DuckDBPyConnection, year: int) -> np.ndarray:
    """Rows of species, observer (numbered), far finds, automatic ones, other finds, automatic."""
    return np.array(
        db.execute(
            f"""
            WITH known AS (SELECT species FROM records WHERE expert AND year < $year
                GROUP BY 1 HAVING count(*) >= {MIN_KNOWN}),
            around AS (SELECT DISTINCT species, x + dx AS x, y + dy AS y
                FROM (SELECT DISTINCT species, x, y FROM records WHERE year < $year),
                range(-{RING}, {RING} + 1) a(dx), range(-{RING}, {RING} + 1) b(dy)),
            judged AS (SELECT r.species, r.observer, r.automatic, a.x IS NULL AS far
                FROM records r JOIN known USING (species)
                LEFT JOIN around a ON (r.species = a.species AND r.x = a.x AND r.y = a.y)
                WHERE r.year = $year AND r.photos > 0
                  AND (r.expert OR r.automatic) AND r.shielded IS NULL AND r.x IS NOT NULL),
            kept AS (SELECT species FROM judged GROUP BY 1
                HAVING count(*) FILTER (far) > 0 AND count(*) FILTER (NOT far) >= {MIN_NEAR})
            SELECT dense_rank() OVER (ORDER BY species) - 1,
              dense_rank() OVER (ORDER BY observer) - 1,
              count(*) FILTER (far), count(*) FILTER (far AND automatic),
              count(*) FILTER (NOT far), count(*) FILTER (NOT far AND automatic)
            FROM judged JOIN kept USING (species) GROUP BY species, observer ORDER BY 1, 2
            """,
            {"year": year},
        ).fetchall(),
        float,
    ).reshape(-1, 6)


def summarise(rows: np.ndarray, seed: int = 1) -> dict | None:
    """Far finds, automatic ones, the number expected and their ratio with a 95% interval.

    The interval resamples species and observers together, because finds share both.
    """
    if not len(rows):
        return None
    species, observer = rows[:, :2].astype(int).T
    n_species, n_observers = species.max() + 1, observer.max() + 1

    def totals(by_species: np.ndarray, by_observer: np.ndarray) -> np.ndarray:
        far, automatic, near, near_automatic = (
            np.bincount(species, by_observer[observer] * column, n_species) for column in rows.T[2:]
        )
        share = np.divide(near_automatic, near, out=np.zeros(n_species), where=near > 0)
        return np.array([far, automatic, far * share]) @ by_species

    far, automatic, expected = totals(np.ones(n_species), np.ones(n_observers))
    if not expected:
        return None
    rng = np.random.default_rng(seed)
    draws = np.array(
        [
            totals(*(rng.multinomial(n, np.full(n, 1 / n)) for n in (n_species, n_observers)))
            for _ in range(DRAWS)
        ]
    )
    draws = draws[draws[:, 2] > 0]
    low, high = np.percentile(draws[:, 1] / draws[:, 2], [2.5, 97.5])
    return {
        "species": int(n_species),
        "far": int(far),
        "automatic": int(automatic),
        "expected": float(expected),
        "ratio": [float(automatic / expected), float(low), float(high)],
    }


if __name__ == "__main__":
    data = Path(sys.argv[1])
    db = connect(data / "obs", data / "taxa.parquet")
    result = {year: summarise(counts(db, year)) for year in YEARS}
    (data / "caution.json").write_text(json.dumps(result))
    print(json.dumps(result, indent=1))
