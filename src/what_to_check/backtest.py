"""Would the checklist rules have pointed at records that were later renamed?

Each record in the October 2023 snapshot is scored as its old species, against the other records
of that species that experts approve today. The record itself, and records of the same species,
square and day, are left out, so a record cannot vouch for itself.
Run as: python -m what_to_check.backtest data
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import duckdb
import numpy as np
import pandas as pd
from scipy.spatial import cKDTree

from what_to_check.risk import MIN_SEASON, SEASON_DAYS, SQUARE_KM
from what_to_check.status import connect

# Unchanged records per species to compare with, the same random ones on every run.
OTHERS = 2000
# Groups with fewer corrected records, species or listed corrections are only part of the total.
MIN_CORRECTED, MIN_SPECIES, MIN_LISTED = 50, 20, 5
RULES = ("listed", "far_2", "far_4", "far_6", "off_season", "alone")


def distances(rows: pd.DataFrame, spots: pd.DataFrame) -> pd.DataFrame:
    """Squares and km from each row to the nearest expert-approved record of another visit.

    ``rows`` has species, x, y, visit. ``spots`` has per species, x and y the number of visits
    with an expert-approved record, and the first one.
    """
    by_species = dict(list(spots.groupby("species")))
    parts = []
    for species, group in rows.groupby("species"):
        group = group.assign(squares=np.inf, km=np.inf)
        if species in by_species:
            there = by_species[species]
            own = group[["x", "y", "visit"]].merge(there, on=["x", "y"], how="left")
            here = (own["visits"] > 1) | (own["first"].notna() & (own["first"] != own.visit))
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


def score(db: duckdb.DuckDBPyConnection, data: Path) -> pd.DataFrame:
    """The corrected records and a sample of the others, with the rules each would have met."""
    db.execute(f"""
        CREATE TEMP TABLE old AS
        SELECT s.id, p.was AS species, p.corrected, s.photo
        FROM '{data}/snapshot2023.parquet' s JOIN '{data}/obs/occurrence.parquet' o USING (id)
        JOIN '{data}/changes.parquet' p ON p.old = s.name AND p.new = o.name
        WHERE p.corrected OR (p.change = 'same'
          AND p.was IN (SELECT was FROM '{data}/changes.parquet' WHERE corrected))
        QUALIFY p.corrected OR
          row_number() OVER (PARTITION BY p.was, p.corrected ORDER BY hash(s.id), s.id) <= {OTHERS}
    """)
    visit = "r.year::INT * 1000 + r.day_start"
    db.execute(f"""
        CREATE TEMP TABLE known AS SELECT DISTINCT species, x, y, {visit} AS visit
        FROM records r SEMI JOIN old USING (species) WHERE expert AND day_start = day_end
    """)
    rows = db.sql(f"""
        SELECT o.*, r.x, r.y, r.day_start AS day, r.expert, {visit} AS visit,
          k.visit IS NOT NULL AS own,
          EXISTS (FROM '{data}/elsewhere.parquet' e WHERE e.species = o.species
            AND e.x BETWEEN r.x - 1 AND r.x + 1 AND e.y BETWEEN r.y - 1 AND r.y + 1) AS supported
        FROM old o JOIN records r USING (id)
        LEFT JOIN known k ON k.species = o.species AND k.x = r.x AND k.y = r.y AND k.visit = {visit}
        WHERE r.day_start = r.day_end
    """).df()
    spots = db.sql("""SELECT species, x, y, count(*) AS visits, min(visit) AS first
        FROM known GROUP BY ALL""").df()
    days = db.sql("SELECT species, visit % 1000 AS day, count(*) AS n FROM known GROUP BY ALL").df()

    table = distances(rows[rows.species.isin(spots.species)], spots)
    # Visits within three weeks of the same time of year, without the record's own visit.
    counts = np.zeros((spots.species.nunique(), 366))
    codes = {s: i for i, s in enumerate(sorted(spots.species.unique()))}
    np.add.at(counts, (days.species.map(codes), days.day - 1), days.n)
    near = sum(np.roll(counts, s, axis=1) for s in range(-SEASON_DAYS, SEASON_DAYS + 1))
    code = table.species.map(codes).to_numpy()
    table["off_season"] = (near[code, table.day - 1] - table.own <= 0) & (
        counts.sum(1)[code] >= MIN_SEASON
    )
    table["alone"] = ~table.supported
    for limit in (2, 4, 6):
        table[f"far_{limit}"] = table.squares >= limit
    table["listed"] = table.far_2 | table.off_season
    return table


def summarise(table: pd.DataFrame, rules: tuple[str, ...]) -> dict:
    """Per rule: share of the corrected records, of the others, the ratio and its interval."""
    result = {
        "corrected": int(table.corrected.sum()),
        "species": int(table[table.corrected].species.nunique()),
        "rules": {},
    }
    for flag in rules:
        case, other = within_species(table, flag)
        shares = [case, other, case / other, *interval(table, flag)]
        result["rules"][flag] = [round(float(share), 4) for share in shares]
    return result


def main(data: Path) -> None:
    db = connect(data / "obs", data / "taxa.parquet")
    table = score(db, data)
    groups = db.sql('SELECT species, any_value("group") AS name FROM names GROUP BY 1').df()
    table["group"] = table.species.map(groups.set_index("species").name).fillna("other")
    table.to_parquet(data / "backtest.parquet")
    result = summarise(table, RULES)
    # An expert looked at both sides here, so it does not matter which records draw attention.
    result["judged"] = summarise(table[table.expert], RULES)
    result["photo"] = summarise(table[table.photo], RULES)
    result["groups"] = {}
    for name, part in table.groupby("group"):
        cases = part[part.corrected]
        enough = len(cases) >= MIN_CORRECTED and cases.species.nunique() >= MIN_SPECIES
        if enough and cases.listed.sum() >= MIN_LISTED:
            result["groups"][name] = summarise(part, ("listed",))
    (data / "backtest.json").write_text(json.dumps(result))
    print(json.dumps(result, indent=1))


if __name__ == "__main__":
    main(Path(sys.argv[1]))
