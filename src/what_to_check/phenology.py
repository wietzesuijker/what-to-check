"""Does leaving out automatic approvals change 2015-2025 phenology trends?

Compares decadal slopes (2015-2025) of season onset (10th-percentile day of year) and season
length (90th minus 10th percentile) between all approved records and expert-approved records
alone. Includes a fixed veteran-observer cohort control and a strict within-(observer, species)
tail-vs-core check in 2025 to separate validation selection from observer-composition shifts.
Run as: python -m what_to_check.phenology data
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import duckdb
import numpy as np
import pandas as pd

from what_to_check.status import connect

FIRST, LAST = 2015, 2025
YEARLY_FIRST = 2012
MIN_YEARS = 9
MIN_EXPERT, MIN_ALL = 15, 20
SEASON_MIN, SEASON_MAX = 45, 320
HIGH_GROWTH = 0.50
VETERAN_MIN = 10
DRAWS = 10_000
MIN_DRAWN_YEARS = 5
THINNINGS = 20
TRENDS = ("onset_all", "onset_expert", "width_all", "width_expert", "onset_bias", "width_bias")
COLUMNS = ["species", "group", "d_auto", "auto_late", *TRENDS, "yearly"]
GROUPS = ("butterflies", "hoverflies", "plants", "dragonflies", "bees", "moths", "beetles")


def weighted_quantiles(days: np.ndarray, weights: np.ndarray) -> tuple[float, float]:
    """Exact 10th and 90th percentile day-of-year from sorted day counts."""
    cdf = np.cumsum(weights) / weights.sum()
    return (
        float(days[np.searchsorted(cdf, 0.10, side="left")]),
        float(days[np.searchsorted(cdf, 0.90, side="left")]),
    )


def slopes(yearly: np.ndarray, weights: np.ndarray) -> np.ndarray:
    """Change per decade along the last axis (years), each year counted `weights` times.

    A missing year is nan. Fewer than two different years give nan.
    """
    w = np.where(np.isnan(yearly), 0.0, weights)
    years = np.arange(yearly.shape[-1])
    with np.errstate(invalid="ignore"):
        away = years - (w @ years / w.sum(-1))[..., None]
        return 10 * (w * away * np.nan_to_num(yearly)).sum(-1) / (w * away**2).sum(-1)


def _with_differences(found: np.ndarray) -> np.ndarray:
    """Add expert minus all, for onset and length. Rounded, so that equal trends differ by 0."""
    return np.concatenate(
        [found, (found[:, [1, 3]] - found[:, [0, 2]]).round(9)],
        axis=1,
    )


def medians(yearly: np.ndarray, rng: np.random.Generator) -> dict:
    """Median over species with a 95% margin over draws of species and years together.

    All species share the drawn years, because a warm spring moves many of them at once.
    """
    span = yearly.shape[-1]
    drawn = []
    while len(drawn) < DRAWS:
        weights = np.bincount(rng.integers(0, span, span), minlength=span).astype(float)
        if np.count_nonzero(weights) < MIN_DRAWN_YEARS:
            continue
        species = rng.integers(0, len(yearly), len(yearly))
        drawn.append(np.nanmedian(_with_differences(slopes(yearly[species], weights)), axis=0))
    middle = np.median(_with_differences(slopes(yearly, np.ones(span))), axis=0)
    low, high = np.percentile(drawn, [2.5, 97.5], axis=0)
    return {
        name: [round(float(value), 2) for value in row]
        for name, row in zip(TRENDS, zip(middle, low, high, strict=True), strict=True)
    }


def species_trends(hist: pd.DataFrame) -> pd.DataFrame:
    """Compute per-species 2015-2025 decadal slopes (days/decade) from a day-of-year histogram."""
    if hist.empty:
        return pd.DataFrame(columns=COLUMNS)
    yr_rows = []
    for (sp, yr), g in hist.groupby(["species", "year"], sort=False):
        n_all = int(g.n_all.sum())
        n_exp = int(g.n_exp.sum())
        if n_exp < MIN_EXPERT or n_all < MIN_ALL:
            continue
        d = g.day_start.to_numpy()
        p10_a, p90_a = weighted_quantiles(d, g.n_all.to_numpy())
        p10_e, p90_e = weighted_quantiles(d, g.n_exp.to_numpy())
        yr_rows.append((sp, g["group"].iloc[0], yr, n_all, n_exp, p10_a, p90_a, p10_e, p90_e))
    if not yr_rows:
        return pd.DataFrame(columns=COLUMNS)
    yr_df = pd.DataFrame(
        yr_rows,
        columns=["species", "group", "year", "n_all", "n_exp", "p10_a", "p90_a", "p10_e", "p90_e"],
    )
    yr_df["n_auto"] = yr_df.n_all - yr_df.n_exp
    out = []
    for sp, g in yr_df.groupby("species", sort=False):
        if len(g) < MIN_YEARS:
            continue
        if g.p10_a.median() < SEASON_MIN or g.p90_a.median() > SEASON_MAX:
            continue
        early = g[g.year <= FIRST + 2]
        late = g[g.year >= LAST - 2]
        if early.empty or late.empty:
            continue
        auto_early = float(early.n_auto.sum() / early.n_all.sum())
        auto_late = float(late.n_auto.sum() / late.n_all.sum())
        yearly = np.full((4, LAST - FIRST + 1), np.nan)
        yearly[:, g.year.to_numpy() - FIRST] = (
            g.p10_a,
            g.p10_e,
            g.p90_a - g.p10_a,
            g.p90_e - g.p10_e,
        )
        found = _with_differences(slopes(yearly, np.ones(yearly.shape[1]))[None])[0]
        out.append((sp, g["group"].iloc[0], auto_late - auto_early, auto_late, *found, yearly))
    return pd.DataFrame(out, columns=COLUMNS)


def thinned(hist: pd.DataFrame, rng: np.random.Generator) -> dict:
    """The same differences when chance, not an expert, picks as many photos per year.

    Shows how much of the difference comes from having fewer photos.
    """
    total, expert = hist.n_all.to_numpy(), hist.n_exp.to_numpy()
    years = hist.groupby(["species", "year"], sort=False).indices.values()
    found = []
    for _ in range(THINNINGS):
        kept = np.zeros_like(expert)
        for rows in years:
            kept[rows] = rng.multivariate_hypergeometric(
                total[rows], expert[rows].sum(), method="marginals"
            )
        trends = species_trends(hist.assign(n_exp=kept))
        high = trends[trends.d_auto >= HIGH_GROWTH]
        found.append((high.onset_bias.median(), high.width_bias.median()))
    onset, width = np.mean(found, axis=0)
    return {"onset_bias": round(float(onset), 2), "width_bias": round(float(width), 2)}


def _summarise(df: pd.DataFrame, rng: np.random.Generator) -> dict:
    if df.empty:
        raise ValueError("no species left to summarise")
    return {"species": len(df), **medians(np.stack(df.yearly.to_list()), rng)}


def _histogram(
    db: duckdb.DuckDBPyConnection, photo_only: bool, veterans_only: bool
) -> pd.DataFrame:
    media = "JOIN media m USING (id)" if photo_only else ""
    photo_where = "AND m.photos > 0" if photo_only else ""
    vet_cte = ""
    vet_join = ""
    if veterans_only:
        vet_cte = f"""
        WITH vets AS (
            SELECT r.observer
            FROM records r JOIN media m USING (id)
            WHERE r.year BETWEEN {FIRST} AND {LAST} AND m.photos > 0
              AND r.observer IS NOT NULL AND r.observer <> ''
            GROUP BY 1
            HAVING count(*) FILTER (r.year BETWEEN {FIRST} AND {FIRST + 2}) >= {VETERAN_MIN}
               AND count(*) FILTER (r.year BETWEEN {LAST - 2} AND {LAST}) >= {VETERAN_MIN}
        )
        """
        vet_join = "SEMI JOIN vets USING (observer)"
    return db.sql(f"""
        {vet_cte}
        SELECT r.year, r.species, any_value(r."group") AS "group", r.day_start,
               count(*) AS n_all, count(*) FILTER (r.expert) AS n_exp
        FROM records r {media} {vet_join}
        WHERE r.year BETWEEN {FIRST} AND {LAST} {photo_where}
          AND (r.expert OR r.automatic)
          AND r.day_start = r.day_end AND r.shielded IS NULL
        GROUP BY 1, 2, 4
        ORDER BY 2, 1, 4
    """).df()


def _within_observer(db: duckdb.DuckDBPyConnection) -> dict:
    df = db.sql(f"""
        WITH hist AS (
            SELECT species,
                   quantile_cont(day_start, 0.05) AS h05,
                   quantile_cont(day_start, 0.10) AS h10,
                   quantile_cont(day_start, 0.90) AS h90,
                   quantile_cont(day_start, 0.95) AS h95
            FROM records
            WHERE year <= {FIRST + 2} AND expert AND day_start = day_end AND shielded IS NULL
            GROUP BY 1 HAVING count(*) >= 50 AND h10 >= {SEASON_MIN} AND h90 <= {SEASON_MAX}
        ),
        y AS (
            SELECT r.species, r."group" AS grp, r.observer, r.expert, r.day_start,
                   CASE WHEN r.day_start < h.h05 OR r.day_start > h.h95 THEN 'tail'
                        WHEN r.day_start >= h.h10 AND r.day_start <= h.h90 THEN 'core'
                        ELSE 'shoulder' END AS band
            FROM records r JOIN media m USING (id) JOIN hist h USING (species)
            WHERE r.year = {LAST} AND m.photos > 0 AND (r.expert OR r.automatic)
              AND r.day_start = r.day_end AND r.shielded IS NULL
              AND r.observer IS NOT NULL AND r.observer <> ''
        ),
        sp_auto AS (
            SELECT species FROM y GROUP BY 1
            HAVING count(*) >= 100 AND avg(CASE WHEN NOT expert THEN 1.0 ELSE 0.0 END) >= 0.50
        ),
        paired AS (
            SELECT observer, species, any_value(grp) AS grp,
                   avg(CASE WHEN expert THEN 1.0 ELSE 0.0 END) FILTER (WHERE band = 'tail') AS tail,
                   avg(CASE WHEN expert THEN 1.0 ELSE 0.0 END) FILTER (WHERE band = 'core') AS core
            FROM y SEMI JOIN sp_auto USING (species)
            GROUP BY 1, 2
            HAVING count(*) FILTER (WHERE band = 'tail') >= 1
               AND count(*) FILTER (WHERE band = 'core') >= 1
        )
        SELECT 'all' AS grp, count(*) AS pairs, count(DISTINCT observer) AS observers,
               avg(core) AS core, avg(tail) AS tail
        FROM paired
        UNION ALL
        SELECT grp, count(*), count(DISTINCT observer), avg(core), avg(tail)
        FROM paired WHERE grp IN ('butterflies', 'moths', 'hoverflies', 'plants')
        GROUP BY grp
    """).df()
    rows = {
        r.grp: {
            "pairs": int(r.pairs),
            "observers": int(r.observers),
            "core": round(float(r.core), 4),
            "tail": round(float(r.tail), 4),
            "ratio": round(float(r.tail / r.core), 2) if r.core else 0.0,
        }
        for r in df.itertuples()
    }
    return rows


def _by_year(db: duckdb.DuckDBPyConnection) -> list[list]:
    hist = db.sql(f"""
        WITH seasonal AS (
            SELECT species
            FROM records
            WHERE year <= {FIRST + 2} AND expert AND day_start = day_end AND shielded IS NULL
            GROUP BY 1 HAVING count(*) >= 50
              AND quantile_cont(day_start, 0.10) >= {SEASON_MIN}
              AND quantile_cont(day_start, 0.90) <= {SEASON_MAX}
        )
        SELECT r.year, r.species, r.day_start,
               count(*) AS n_all, count(*) FILTER (r.expert) AS n_exp
        FROM records r JOIN media m USING (id) SEMI JOIN seasonal USING (species)
        WHERE r.year BETWEEN {YEARLY_FIRST} AND {LAST} AND m.photos > 0
          AND (r.expert OR r.automatic)
          AND r.day_start = r.day_end AND r.shielded IS NULL
        GROUP BY 1, 2, 3
        ORDER BY 1, 2, 3
    """).df()
    by_yr: dict[int, list[tuple[float, float]]] = {}
    for (yr, _), g in hist.groupby(["year", "species"], sort=False):
        n_all, n_exp = int(g.n_all.sum()), int(g.n_exp.sum())
        if n_exp < MIN_EXPERT or n_all < 30:
            continue
        d = g.day_start.to_numpy()
        p10_a, p90_a = weighted_quantiles(d, g.n_all.to_numpy())
        p10_e, p90_e = weighted_quantiles(d, g.n_exp.to_numpy())
        by_yr.setdefault(int(yr), []).append(
            ((n_all - n_exp) / n_all, (p90_e - p10_e) - (p90_a - p10_a))
        )
    return [
        [
            yr,
            len(vals),
            round(float(np.mean([v[0] for v in vals])), 4),
            round(float(np.mean([v[1] for v in vals])), 2),
        ]
        for yr, vals in sorted(by_yr.items())
    ]


def result(db: duckdb.DuckDBPyConnection) -> dict:
    rng = np.random.default_rng(1)
    hist = _histogram(db, photo_only=True, veterans_only=False)
    photos = species_trends(hist)
    veterans = species_trends(_histogram(db, photo_only=True, veterans_only=True))
    all_rec = species_trends(_histogram(db, photo_only=False, veterans_only=False))
    vet_count = db.sql(f"""
        SELECT count(*) FROM (
            SELECT r.observer FROM records r JOIN media m USING (id)
            WHERE r.year BETWEEN {FIRST} AND {LAST} AND m.photos > 0
              AND r.observer IS NOT NULL AND r.observer <> ''
            GROUP BY 1
            HAVING count(*) FILTER (r.year BETWEEN {FIRST} AND {FIRST + 2}) >= {VETERAN_MIN}
               AND count(*) FILTER (r.year BETWEEN {LAST - 2} AND {LAST}) >= {VETERAN_MIN}
        )
    """).fetchall()[0][0]
    group_rows = []
    for name in GROUPS:
        sub = photos[photos["group"] == name]
        if sub.empty:
            continue
        group_rows.append(
            [
                name,
                int(len(sub)),
                round(float(sub.d_auto.median()), 3),
                round(float(sub.onset_all.median()), 1),
                round(float(sub.onset_expert.median()), 1),
                round(float(sub.width_all.median()), 1),
                round(float(sub.width_expert.median()), 1),
                round(float(sub.width_bias.median()), 1),
            ]
        )
    return {
        "years": [FIRST, LAST],
        "photos": {
            "all": _summarise(photos, rng),
            "high_growth": _summarise(photos[photos.d_auto >= HIGH_GROWTH], rng),
            "corr_width": round(float(np.corrcoef(photos.width_bias, photos.d_auto)[0, 1]), 2)
            if len(photos) > 2
            else 0.0,
            "longer": round(float((photos.width_bias > 0).mean()), 4),
            "shorter": round(float((photos.width_bias < 0).mean()), 4),
            "groups": group_rows,
            "thinned": thinned(hist, np.random.default_rng(7)),
        },
        "veterans": {
            "observers": int(vet_count),
            "all": _summarise(veterans, rng),
            "high_growth": _summarise(veterans[veterans.d_auto >= HIGH_GROWTH], rng),
        },
        "all_records": {
            "all": _summarise(all_rec, rng),
            "high_growth": _summarise(all_rec[all_rec.d_auto >= HIGH_GROWTH], rng),
            "high_late": _summarise(all_rec[all_rec.auto_late >= HIGH_GROWTH], rng),
        },
        "within_observer": _within_observer(db),
        "by_year": _by_year(db),
    }


if __name__ == "__main__":
    data = Path(sys.argv[1])
    db = connect(data / "obs", data / "taxa.parquet", memory="8GB")
    db.execute(f"CREATE VIEW media AS SELECT * FROM '{data}/obs/media.parquet'")
    found = result(db)
    (data / "phenology.json").write_text(json.dumps(found))
    print(json.dumps(found, indent=1))
