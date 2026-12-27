"""Draw a blind checklist and estimate the error rate of automatic approval from the answers.

The checklist mixes a random draw from all records with extra draws from the riskiest ones.
Within each stratum every record has the same chance, so the strata can be weighted back.

Run as: python -m what_to_check.audit data/candidates.parquet data/audit.parquet
"""

from __future__ import annotations

import sys
from math import sqrt
from pathlib import Path

import duckdb
import numpy as np
import pandas as pd

ANSWERS = {"correct", "wrong", "unsure"}
Z = 1.959964
SEED = 20261222
SIZE = 100
# A group needs this many flagged records before its risky part can be measured apart.
MIN_FLAGGED = 15


def draw(records: pd.DataFrame, n_random: int, n_high: int, high_share: float, seed: int):
    """Return the checklist in random order and the number of records in each stratum.

    ``records`` needs unique ``id`` and a ``risk`` score. Show experts the ``id`` only.
    """
    if records.id.duplicated().any() or records.risk.isna().any():
        raise ValueError("records need unique ids and a risk score")
    n_top = round(len(records) * high_share)
    if n_random + n_high > len(records) or n_high > n_top:
        raise ValueError("not enough records for this draw")
    rng = np.random.default_rng(seed)
    # Sorting by id first makes the draw independent of input order, the shuffle breaks risk ties.
    pool = records.sort_values("id").sample(frac=1, random_state=rng)
    high = pool.risk.rank(method="first", ascending=False) <= n_top
    pool = pool.assign(stratum=np.where(high, "high", "rest"))
    random = pool.sample(n_random, random_state=rng)
    left = pool[high & ~pool.id.isin(random.id)]
    extra = left.sample(min(n_high, len(left)), random_state=rng)
    picked = pd.concat([random.assign(draw="random"), extra.assign(draw="high")])
    sizes = {"high": n_top, "rest": len(records) - n_top}
    return picked.sample(frac=1, random_state=rng).reset_index(drop=True), sizes


def wilson(wrong: int, n: int) -> tuple[float, float]:
    if n == 0:
        return 0.0, 1.0
    p, z2 = wrong / n, Z * Z
    middle = (p + z2 / (2 * n)) / (1 + z2 / n)
    half = Z * sqrt(p * (1 - p) / n + z2 / (4 * n * n)) / (1 + z2 / n)
    return max(0.0, middle - half), min(1.0, middle + half)


def settle(answers: pd.DataFrame) -> pd.DataFrame:
    """One answer per record. Experts who disagree, or cannot tell, leave the record undecided."""
    judged = answers[answers.answer != "unsure"].groupby("id").answer
    agreed = judged.first()[judged.nunique() == 1]
    once = answers.drop_duplicates("id")
    return once.assign(answer=once.id.map(agreed).fillna("unsure"))


def estimate(answers: pd.DataFrame, sizes: dict[str, int]) -> dict:
    """Weighted share of wrong records with a 95% interval, among records an expert could judge.

    ``answers`` has one row per record. Strata count by how many of their records can be judged,
    so a stratum with many unclear photos does not weigh too much.

    Wilson intervals per stratum are combined by the MOVER method, which holds up at low rates
    where the usual normal interval fails.
    """
    if not set(answers.answer) <= ANSWERS or not set(answers.stratum) <= set(sizes):
        raise ValueError("unknown answer or stratum")
    judged = answers[answers.answer != "unsure"]
    asked, clear = answers.stratum.value_counts(), judged.stratum.value_counts()
    for stratum, size in sizes.items():
        if size and stratum not in clear:
            raise ValueError(f"no judged records in stratum {stratum}")
    parts = {s: size * clear[s] / asked[s] for s, size in sizes.items() if size}
    total = sum(parts.values())
    rate = below = above = 0.0
    for stratum, size in parts.items():
        mine = judged[judged.stratum == stratum]
        wrong, n, weight = int((mine.answer == "wrong").sum()), len(mine), size / total
        low, high = wilson(wrong, n)
        rate += weight * wrong / n
        below += (weight * (wrong / n - low)) ** 2
        above += (weight * (high - wrong / n)) ** 2
    return {
        "rate": rate,
        "low": max(0.0, rate - sqrt(below)),
        "high": min(1.0, rate + sqrt(above)),
        "judged": len(judged),
        "unsure": len(answers) - len(judged),
    }


def write_audit(candidates: Path, out: Path) -> None:
    """Draw one checklist per group, with the stratum sizes needed to weight the answers."""
    groups = duckdb.sql(f"""
        SELECT "group", count(*) FILTER (far OR off_season) AS flagged FROM '{candidates}'
        GROUP BY 1 HAVING flagged >= {MIN_FLAGGED} ORDER BY 1
    """).fetchall()
    parts = []
    for group, flagged in groups:
        frame = duckdb.execute(
            f"""SELECT id, "group", species, dutch, (far OR off_season)::INT AS risk
            FROM '{candidates}' WHERE "group" = ?""",
            [group],
        ).df()
        picked, sizes = draw(frame, SIZE, min(SIZE, flagged), flagged / len(frame), SEED)
        parts.append(picked.assign(size_high=sizes["high"], size_rest=sizes["rest"]))
    pd.concat(parts, ignore_index=True).to_parquet(out, index=False)


if __name__ == "__main__":
    write_audit(Path(sys.argv[1]), Path(sys.argv[2]))
