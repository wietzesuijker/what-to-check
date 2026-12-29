"""Does today's empirical season order photo-less automatic approvals for field visits?

For species resting in a square on automatic approvals without a photo, only a new visit with a
photo lets an expert judge the record. This module builds compact 36-period (10-day) seasonal
profiles from dated records and runs a leak-free backtest on 2024 and 2025: for each first-photo
visit in a square with more than ten photo-less candidates, it compares date-aware ordering
(30-day circular window share from prior years) against a date-free ordering by how many photo
records the species has in the country. Ties count as the middle of the tied places.
Run as: python -m what_to_check.field_season data
"""

from __future__ import annotations

import json
import sys
import tempfile
from pathlib import Path

import duckdb
import numpy as np
import pandas as pd

from what_to_check.status import connect

PERIODS = 36
YEARS = (2024, 2025)
MIN_EXPERT = 20
MIN_DATED = 10
ACTIVE_SHARE = 0.05
DRAWS = 500
ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz"
SEASON_DAYS = (("winter", 360), ("spring", 105), ("summer", 195), ("autumn", 285))


def window_shares(counts: np.ndarray) -> np.ndarray:
    """For an (N, 36) count array, return the circular 30-day window share per 10-day bin."""
    arr = np.asarray(counts, dtype=float)
    totals = arr.sum(axis=1, keepdims=True)
    safe = np.where(totals > 0, totals, 1.0)
    rolled = np.roll(arr, -1, axis=1) + arr + np.roll(arr, 1, axis=1)
    return np.where(totals > 0, rolled / safe, 0.0)


def encode_season(counts: np.ndarray) -> str:
    """Encode a 36-bin count vector as 36 base-36 chars (0..35% 30-day share), or '' if sparse."""
    arr = np.asarray(counts, dtype=float)
    if arr.sum() < MIN_DATED:
        return ""
    shares = window_shares(arr[None, :])[0]
    return "".join(ALPHABET[min(35, int(round(s * 100)))] for s in shares)


def middle_rank(values: np.ndarray, pos: int) -> float:
    """Rank from the top, ties at the middle of their places so no order gains from them."""
    ahead = (values > values[pos]).sum()
    return float(ahead + ((values == values[pos]).sum() + 1) / 2)


def quarter_of(day: int) -> str:
    if day >= 335 or day < 60:
        return "winter"
    if day < 152:
        return "spring"
    if day < 244:
        return "summer"
    return "autumn"


def boot_diff(df: pd.DataFrame, a_col: str, b_col: str, k: int, seed: int = 1) -> list[float]:
    """Top-k hit rate for two ranks and 95% CI of their difference over species and observer."""
    if df.empty:
        return [0.0, 0.0, 0.0, 0.0, 0.0]
    rng = np.random.default_rng(seed)
    codes = [pd.factorize(df[c], use_na_sentinel=False)[0] for c in ("species", "observer")]
    a_v = (df[a_col] <= k).to_numpy(float)
    b_v = (df[b_col] <= k).to_numpy(float)
    diff = a_v - b_v
    draws = []
    for _ in range(DRAWS):
        w = np.ones(len(df))
        for code in codes:
            n = code.max() + 1
            w *= rng.multinomial(n, np.full(n, 1 / n))[code]
        if w.sum() > 0:
            draws.append((w @ diff) / w.sum())
    lo, hi = np.percentile(draws, [2.5, 97.5])
    return [float(a_v.mean()), float(b_v.mean()), float(diff.mean()), float(lo), float(hi)]


def evaluate_year(db: duckdb.DuckDBPyConnection, year: int) -> dict:
    """Out-of-time backtest: prior-year phenology ordering first-photo visits in `year`."""
    cand = db.execute(
        """
        SELECT species, x, y,
          any_value(red_list) IS NOT NULL OR coalesce(any_value(invasive), false) AS listed,
          max(year) AS last_year, count(*) AS n_auto
        FROM records
        WHERE year < $year AND shielded IS NULL AND species IS NOT NULL AND x IS NOT NULL
        GROUP BY species, x, y
        HAVING bool_and(coalesce(automatic, false) AND photos = 0)
        """,
        {"year": year},
    ).df()
    pheno = db.execute(
        """
        WITH sp AS (SELECT DISTINCT species FROM cand)
        SELECT r.species, least((r.day_start - 1) // 10, 35) AS b,
          count(*) FILTER (WHERE r.expert) AS exp_n, count(*) AS all_n,
          count(*) FILTER (WHERE r.photos > 0) AS photo_n
        FROM records r SEMI JOIN sp USING (species)
        WHERE r.year < $year AND r.day_start IS NOT NULL AND r.day_start = r.day_end
        GROUP BY 1, 2
        """,
        {"year": year},
    ).df()
    hits = db.execute(
        """
        SELECT r.species, r.x, r.y, min(r.day_start) AS day,
          bool_or(r.expert) AS reviewed, arg_min(r.observer, r.id) AS observer
        FROM records r SEMI JOIN cand USING (species, x, y)
        WHERE r.year = $year AND r.photos > 0
          AND r.day_start IS NOT NULL AND r.day_start = r.day_end
        GROUP BY 1, 2, 3
        """,
        {"year": year},
    ).df()

    sp_list = cand["species"].unique()
    sp_idx = {s: i for i, s in enumerate(sp_list)}
    exp_mat = np.zeros((len(sp_list), PERIODS), dtype=float)
    all_mat = np.zeros((len(sp_list), PERIODS), dtype=float)
    photo_n = np.zeros(len(sp_list))
    for row in pheno.itertuples(index=False):
        i = sp_idx[row.species]
        photo_n[i] += row.photo_n
        exp_mat[i, int(row.b)] = row.exp_n
        all_mat[i, int(row.b)] = row.all_n
    use_mat = np.where(exp_mat.sum(axis=1, keepdims=True) >= MIN_EXPERT, exp_mat, all_mat)
    shares = window_shares(use_mat)

    cand["si"] = cand["species"].map(sp_idx)
    cand["blind"] = (
        cand["listed"].astype(int) * 1_000_000
        + cand["last_year"] * 100
        + np.minimum(cand["n_auto"], 99)
    )
    sq_groups = {
        (int(x), int(y)): (grp["si"].to_numpy(np.int32), grp["blind"].to_numpy(np.int64))
        for (x, y), grp in cand.groupby(["x", "y"], sort=False)
    }

    rows = []
    for h in hits.itertuples(index=False):
        si_arr, blind_arr = sq_groups[(int(h.x), int(h.y))]
        if len(si_arr) <= 10:
            continue
        b = min((int(h.day) - 1) // 10, PERIODS - 1)
        pos = int(np.where(si_arr == sp_idx[h.species])[0][0])
        s_arr = shares[si_arr, b]
        common_rank = middle_rank(photo_n[si_arr], pos)
        pheno_key = s_arr * 1e9 + blind_arr * 1e-3
        pheno_rank = middle_rank(pheno_key, pos)
        rows.append(
            (
                h.species,
                h.observer,
                bool(h.reviewed),
                quarter_of(int(h.day)),
                common_rank,
                pheno_rank,
            )
        )

    ev = pd.DataFrame(
        rows, columns=["species", "observer", "reviewed", "quarter", "common", "pheno"]
    )
    return {
        "candidates": int(len(cand)),
        "hits": int(len(ev)),
        "reviewed": int(ev["reviewed"].sum()),
        "top5": boot_diff(ev, "pheno", "common", 5),
        "top10": boot_diff(ev, "pheno", "common", 10),
        "top10_reviewed": boot_diff(ev[ev["reviewed"]], "pheno", "common", 10),
        "quarters": {
            q: [int(len(part)), *boot_diff(part, "pheno", "common", 10)]
            for q in ("winter", "spring", "summer", "autumn")
            if not (part := ev[ev["quarter"] == q]).empty
        },
    }


def coverage(db: duckdb.DuckDBPyConnection, cells_path: Path, taxa_path: Path) -> dict:
    """Share of land squares with >=1 active unshielded photo-less species across four seasons."""
    cells = db.execute(
        f"""
        SELECT c.* FROM read_parquet('{cells_path}') c
        ANTI JOIN (FROM read_parquet('{taxa_path}') WHERE shielded IS NOT NULL) USING (species)
        WHERE c.expert = 0 AND c.auto_photo = 0
        """
    ).df()
    land = db.sql("SELECT DISTINCT x, y FROM records WHERE province IS NOT NULL").df()
    pheno = db.execute(
        f"""
        WITH sp AS (
          SELECT DISTINCT c.species FROM read_parquet('{cells_path}') c
          ANTI JOIN (FROM read_parquet('{taxa_path}') WHERE shielded IS NOT NULL) USING (species)
          WHERE c.expert = 0 AND c.auto_photo = 0
        )
        SELECT r.species, least((r.day_start - 1) // 10, 35) AS b,
          count(*) FILTER (WHERE r.expert) AS exp_n, count(*) AS all_n
        FROM records r SEMI JOIN sp USING (species)
        WHERE r.day_start IS NOT NULL AND r.day_start = r.day_end
        GROUP BY 1, 2
        """
    ).df()
    sp_list = cells["species"].unique()
    sp_idx = {s: i for i, s in enumerate(sp_list)}
    exp_mat = np.zeros((len(sp_list), PERIODS), dtype=float)
    all_mat = np.zeros((len(sp_list), PERIODS), dtype=float)
    for row in pheno.itertuples(index=False):
        if row.species in sp_idx:
            i = sp_idx[row.species]
            exp_mat[i, int(row.b)] = row.exp_n
            all_mat[i, int(row.b)] = row.all_n
    use_mat = np.where(exp_mat.sum(axis=1, keepdims=True) >= MIN_EXPERT, exp_mat, all_mat)
    shares = window_shares(use_mat)
    cells["si"] = cells["species"].map(sp_idx)
    land_set = set(zip(land["x"].astype(int), land["y"].astype(int), strict=False))
    land_mask = [(int(x), int(y)) in land_set for x, y in zip(cells["x"], cells["y"], strict=False)]
    land_cells = cells[land_mask]
    seasons = {}
    for name, day in SEASON_DAYS:
        b = min((day - 1) // 10, PERIODS - 1)
        active = set(np.where(shares[:, b] >= ACTIVE_SHARE)[0])
        counts = land_cells[land_cells["si"].isin(active)].groupby(["x", "y"]).size().to_dict()
        own = sum(1 for sq in land_set if counts.get(sq, 0) > 0)
        near = sum(
            1
            for x, y in land_set
            if any(counts.get((x + dx, y + dy), 0) > 0 for dx in (-1, 0, 1) for dy in (-1, 0, 1))
        )
        seasons[name] = {
            "own": own / len(land_set) if land_set else 0.0,
            "near": near / len(land_set) if land_set else 0.0,
            "median": float(pd.Series(list(counts.values())).median()) if counts else 0.0,
        }
    return {"cells": int(len(cells)), "squares": len(land_set), "seasons": seasons}


def species_seasons(db: duckdb.DuckDBPyConnection, names: list[str]) -> dict[str, str]:
    """Encoded 36-period seasonal profile for each requested species from dated records."""
    if not names:
        return {}
    frame = pd.DataFrame({"species": list(dict.fromkeys(names))})
    db.register("_season_sp", frame)
    pheno = db.sql(f"""
        SELECT r.species, least((r.day_start - 1) // 10, {PERIODS - 1}) AS b,
          count(*) FILTER (WHERE r.expert) AS exp_n, count(*) AS all_n
        FROM records r SEMI JOIN _season_sp USING (species)
        WHERE r.day_start IS NOT NULL AND r.day_start = r.day_end
        GROUP BY 1, 2
    """).df()
    idx = {s: i for i, s in enumerate(frame["species"])}
    exp_mat = np.zeros((len(idx), PERIODS), dtype=float)
    all_mat = np.zeros((len(idx), PERIODS), dtype=float)
    for row in pheno.itertuples(index=False):
        i = idx[row.species]
        exp_mat[i, int(row.b)] = row.exp_n
        all_mat[i, int(row.b)] = row.all_n
    use_mat = np.where(exp_mat.sum(axis=1, keepdims=True) >= MIN_EXPERT, exp_mat, all_mat)
    return {s: encode_season(use_mat[i]) for s, i in idx.items()}


if __name__ == "__main__":
    data = Path(sys.argv[1])
    spill = Path(tempfile.gettempdir()) / "wtc_duckdb_spill"
    years = {}
    for year in YEARS:
        with connect(data / "obs", data / "taxa.parquet") as db:
            db.execute("SET threads = 2")
            db.execute("SET preserve_insertion_order = false")
            db.execute(f"SET temp_directory = '{spill}'")
            years[str(year)] = evaluate_year(db, year)
        print(year, json.dumps(years[str(year)]), flush=True)
    with connect(data / "obs", data / "taxa.parquet") as db:
        db.execute("SET threads = 2")
        db.execute("SET preserve_insertion_order = false")
        db.execute(f"SET temp_directory = '{spill}'")
        cov = coverage(db, data / "cells.parquet", data / "taxa.parquet")
    out = {"years": years, "coverage": cov}
    (data / "field_season.json").write_text(json.dumps(out))
    print("coverage", json.dumps(cov), flush=True)
