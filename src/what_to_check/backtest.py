"""Would the checklist rules have pointed at moth records that were later renamed?

Each record named in the October 2023 export is scored as its old species, against the other
records of that species that experts approve today. The record itself, and records of the same
species, square and day, are left out, so a record cannot vouch for itself.
Run as: python -m what_to_check.backtest data
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.spatial import cKDTree

from what_to_check.risk import MIN_SEASON, SEASON_DAYS, SQUARE_KM
from what_to_check.status import connect

# The same change made this often is a decision about a name, not about single records.
BATCH = 20


def single_corrections(changes: pd.DataFrame) -> pd.Series:
    """True for records that got another species, leaving out spelling, genus and batch changes."""
    renamed = changes.change.eq("renamed")
    epithet = [changes[c].fillna("").str.split().str[-1].str[:5] for c in ("was", "now")]
    size = changes.groupby(["was", "now"]).id.transform("size")
    return renamed & (epithet[0] != epithet[1]) & (size < BATCH)


def distances(rows: pd.DataFrame, known: pd.DataFrame) -> pd.DataFrame:
    """Squares and km from each row to the nearest expert-approved record of another visit.

    ``rows`` has species, x, y, visit. ``known`` has one row per species, x, y, visit.
    """
    spots = known.groupby(["species", "x", "y"]).visit.agg(["nunique", "first"]).reset_index()
    by_species = dict(list(spots.groupby("species")))
    parts = []
    for species, group in rows.groupby("species"):
        group = group.assign(squares=np.inf, km=np.inf)
        if species in by_species:
            there = by_species[species]
            own = group[["x", "y", "visit"]].merge(there, on=["x", "y"], how="left")
            here = (own["nunique"] > 1) | (own["first"].notna() & (own["first"] != own.visit))
            spot, target = there[["x", "y"]].to_numpy(), group[["x", "y"]].to_numpy()
            for column, scale, norm in (("squares", (1, 1), np.inf), ("km", SQUARE_KM, 2)):
                k = min(2, len(spot))
                near = cKDTree(spot * scale).query(target * scale, k=[1, 2][:k], p=norm)[0]
                # The nearest square is the record's own if an expert approved the species there.
                other = near[:, 1] if k == 2 else np.full(len(near), np.inf)
                away = np.where(near[:, 0] > 0, near[:, 0], other)
                group[column] = np.where(here, 0, away)
        parts.append(group)
    return pd.concat(parts)


def within_species(table: pd.DataFrame, flag: str) -> tuple[float, float]:
    """Share flagged among corrected records, and among others of the same species mix."""
    cases = table[table.corrected]
    others = table[~table.corrected].groupby("species")[flag].mean()
    cases = cases[cases.species.isin(others.index)]
    return cases[flag].mean(), others[cases.species].mean()


def interval(table: pd.DataFrame, flag: str, draws: int = 2000, seed: int = 1) -> np.ndarray:
    """95% interval of the ratio of the two shares, resampling species."""
    others = table[~table.corrected].groupby("species")[flag].mean()
    cases = table[table.corrected & table.species.isin(others.index)]
    per = cases.groupby("species")[flag].agg(["sum", "size"])
    base = (others[per.index] * per["size"]).to_numpy()
    pick = np.random.default_rng(seed).integers(0, len(per), (draws, len(per)))
    return np.quantile(per["sum"].to_numpy()[pick].sum(1) / base[pick].sum(1), [0.025, 0.975])


def main(data: Path) -> None:
    changes = pd.read_parquet(data / "moth_changes.parquet")
    changes["corrected"] = single_corrections(changes)
    changes = changes[changes.corrected | changes.change.eq("same")]
    db = connect(data / "obs", data / "taxa.parquet")
    db.register("old", changes[["id", "was", "corrected"]])
    db.execute("CREATE TABLE wanted AS SELECT DISTINCT was AS species FROM old WHERE corrected")
    visit = "r.year::INT * 1000 + r.day_start AS visit"
    rows = db.sql(f"""SELECT o.id, o.was AS species, o.corrected, r.x, r.y, r.day_start AS day,
        r.photos > 0 AS photo, r.automatic, r.expert, {visit}
        FROM old o JOIN wanted w ON w.species = o.was JOIN records r ON r.id = o.id
        WHERE r.day_start = r.day_end""").df()
    known = db.sql(f"""SELECT DISTINCT species, x, y, r.day_start AS day, {visit}
        FROM records r SEMI JOIN wanted USING (species)
        WHERE r.expert AND r.day_start = r.day_end""").df()
    table = distances(rows, known)

    # Visits within three weeks of the same time of year, without the record's own visit.
    counts = np.zeros((known.species.nunique(), 366))
    codes = {s: i for i, s in enumerate(sorted(known.species.unique()))}
    np.add.at(counts, (known.species.map(codes), known.day - 1), 1)
    near = sum(np.roll(counts, s, axis=1) for s in range(-SEASON_DAYS, SEASON_DAYS + 1))
    table = table[table.species.isin(codes)]
    own = (
        table.merge(
            known[["species", "x", "y", "visit"]].assign(own=1),
            how="left",
            on=["species", "x", "y", "visit"],
        )
        .own.fillna(0)
        .to_numpy()
    )
    code = table.species.map(codes).to_numpy()
    table["off_season"] = (near[code, table.day - 1] - own <= 0) & (
        counts.sum(1)[code] >= MIN_SEASON
    )
    db.register("scored", table[["id", "species", "x", "y"]])
    seen = db.sql(f"""SELECT DISTINCT s.id FROM scored s JOIN '{data}/elsewhere.parquet' e
        ON e.species = s.species AND e.x BETWEEN s.x - 1 AND s.x + 1
        AND e.y BETWEEN s.y - 1 AND s.y + 1""").df()
    table["alone"] = ~table.id.isin(seen.id)
    for limit in (2, 3, 4, 6):
        table[f"far_{limit}"] = table.squares >= limit
    table["listed"] = table.far_2 | table.off_season
    table.to_parquet(data / "backtest.parquet")

    result = {
        "corrected": int(table.corrected.sum()),
        "species": int(table[table.corrected].species.nunique()),
        "others": int((~table.corrected).sum()),
        "expert_now": int(table[table.corrected].expert.sum()),
        "rules": {},
    }
    for flag in ("listed", "far_2", "far_3", "far_4", "far_6", "off_season", "alone"):
        case, other = within_species(table, flag)
        shares = [case, other, case / other, *interval(table, flag)]
        result["rules"][flag] = [round(float(share), 4) for share in shares]
    (data / "backtest.json").write_text(json.dumps(result))
    print(json.dumps(result, indent=1))


if __name__ == "__main__":
    main(Path(sys.argv[1]))
