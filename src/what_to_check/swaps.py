"""What share of mix-ups would the list catch? A simulation with real look-alikes.

Every rename since the snapshot names a pair: the species it was called and the species it became.
Records that experts approved as the second species are given the first name, and the rules of the
list are applied to them. The share that meets a rule is compared with the share among the renames
themselves.

Run as: python -m what_to_check.swaps data, after ``backtest``.
"""

from __future__ import annotations

import json
import sys
from itertools import pairwise
from pathlib import Path

import duckdb
import numpy as np
import pandas as pd
from scipy.spatial import cKDTree

from what_to_check.backtest import summarise as compare
from what_to_check.risk import MIN_SEASON, SEASON_DAYS
from what_to_check.status import connect

PER_SPECIES = 500
MOSTLY = 0.5
BANDS = (-1, 0.1, 0.5, 0.7, 1)


def caught(
    pairs: pd.DataFrame, others: pd.DataFrame, squares: pd.DataFrame, days: pd.DataFrame
) -> pd.DataFrame:
    """Add to each pair the share of records of ``became`` that would stand out as ``was``.

    ``others`` holds records of the species in ``became``, ``squares`` and ``days`` the squares
    and dates of records (``n`` each) that experts approved of the species in ``was``.
    """
    records = dict(list(others.groupby("species")))
    trees = {s: cKDTree(rows[["x", "y"]]) for s, rows in squares.groupby("species")}
    near = {}
    for species, rows in days.groupby("species"):
        if rows.n.sum() >= MIN_SEASON:
            wheel = np.bincount(rows.day - 1, rows.n, 366)
            near[species] = sum(np.roll(wheel, s) for s in range(-SEASON_DAYS, SEASON_DAYS + 1))
    kept = pairs[pairs.was.isin(trees) & pairs.became.isin(records)]
    shares = []
    for was, became in zip(kept.was, kept.became, strict=True):
        rows = records[became]
        far = trees[was].query(rows[["x", "y"]], p=np.inf)[0] >= 2
        off = near[was][rows.day - 1] == 0 if was in near else False
        shares.append((far | off).mean())
    return kept.assign(caught=shares)


def summarise(pairs: pd.DataFrame, seen: pd.Series, draws: int = 2000, seed: int = 1) -> dict:
    """Share caught, each pair weighed by its renames ``n``, with a 95% interval over species."""
    per = pairs.assign(hits=pairs.n * pairs.caught).groupby("was")[["hits", "n"]].sum().to_numpy()
    pick = np.random.default_rng(seed).integers(0, len(per), (draws, len(per)))
    drawn = per[pick].sum(1)
    low, high = np.quantile(drawn[:, 0] / drawn[:, 1], [0.025, 0.975])
    share = per[:, 0].sum() / per[:, 1].sum()
    return {
        "caught": [round(float(v), 4) for v in (share, low, high)],
        "species": len(per),
        "renames": len(seen),
        "seen": int(seen.sum()),
    }


def report(
    table: pd.DataFrame, tested: pd.DataFrame, automatic: pd.DataFrame, listed: pd.DataFrame
) -> dict:
    """The simulation beside the real renames, for all species and the mostly automatic ones.

    ``tested`` is the table of ``backtest``, ``automatic`` holds the result of ``shares``.
    """
    tested = tested[tested.species.isin(table.was)]
    renamed = tested[tested.corrected]
    mostly = set(automatic.index[automatic > MOSTLY])

    def within(species: set) -> dict:
        real = renamed[renamed.species.isin(species)]
        return summarise(table[table.was.isin(species)], real.listed)

    def band(low: float, high: float) -> dict:
        species = set(automatic.index[(automatic > low) & (automatic <= high)])
        part = round(float(listed.species.isin(species).mean()), 4)
        ratio = compare(tested[tested.species.isin(species)], ("listed",))["rules"]["listed"]
        return {"from": max(low, 0), "to": high, "list": part, "ratio": ratio, **within(species)}

    return {
        "all": summarise(table, renamed.listed),
        "mostly": within(mostly),
        "bands": [band(low, high) for low, high in pairwise(BANDS)],
        "nearest": round(float((listed[listed.far].squares == 2).mean()), 4),
    }


def shares(db: duckdb.DuckDBPyConnection) -> pd.Series:
    """Per species, the share approved automatically among its records with a photo."""
    rows = db.sql("""
        SELECT species, avg(automatic::INT) AS share FROM records
        WHERE photos > 0 AND (automatic OR expert) GROUP BY 1
    """).df()
    return rows.set_index("species").share


def main(data: Path) -> None:
    db: duckdb.DuckDBPyConnection = connect(data / "obs", data / "taxa.parquet", memory="5GB")
    pairs = db.sql(f"""
        SELECT was, now AS became, sum(n) AS n FROM '{data}/changes.parquet'
        WHERE corrected AND was != now
          AND was NOT IN (SELECT name FROM '{data}/taxa.parquet' WHERE shielded IS NOT NULL)
        GROUP BY ALL ORDER BY ALL
    """).df()
    db.register("pairs", pairs)
    # Without the renamed records themselves, or the simulation would partly repeat the test.
    others = db.sql(f"""
        SELECT species, x, y, day_start AS day FROM records
        WHERE expert AND photos > 0 AND day_start = day_end
          AND species IN (SELECT became FROM pairs)
          AND id NOT IN (SELECT id FROM '{data}/backtest.parquet' WHERE corrected)
        QUALIFY row_number() OVER (PARTITION BY species ORDER BY hash(id), id) <= {PER_SPECIES}
    """).df()
    squares = db.sql(f"""
        SELECT species, x, y FROM '{data}/cells.parquet'
        WHERE expert > 0 AND species IN (SELECT was FROM pairs)
    """).df()
    days = db.sql("""
        SELECT species, day_start AS day, count(*) AS n FROM records
        WHERE expert AND day_start = day_end AND species IN (SELECT was FROM pairs) GROUP BY ALL
    """).df()
    listed = db.sql(f"""
        SELECT species, far, squares FROM '{data}/candidates.parquet' WHERE far OR off_season
    """).df()
    tested = pd.read_parquet(data / "backtest.parquet", columns=["species", "corrected", "listed"])
    table = caught(pairs, others, squares, days)
    result = report(table, tested, shares(db), listed)
    (data / "swaps.json").write_text(json.dumps(result, allow_nan=False))
    print(json.dumps(result, indent=1, allow_nan=False))


if __name__ == "__main__":
    main(Path(sys.argv[1]))
