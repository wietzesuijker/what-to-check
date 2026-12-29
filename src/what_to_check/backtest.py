"""Would the checklist rules have pointed at records that were later renamed?

Each record in the October 2023 snapshot is scored as its old species, against the other records
in that snapshot that experts approve today or that were renamed since. Without the renamed ones,
two records of one misnamed find would look alone now, though they supported each other then.
Records of the same species, square and day are left out, so a record cannot vouch for itself.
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

from what_to_check.names import view_elsewhere
from what_to_check.risk import MIN_SEASON, SEASON_DAYS, SQUARE_KM
from what_to_check.status import connect

# Unchanged records per species to compare with, the same random ones on every run.
OTHERS = 2000
# Groups with fewer corrected records, species or listed corrections are only part of the total.
MIN_CORRECTED, MIN_SPECIES, MIN_LISTED = 50, 20, 5
# How many of the most remote records to look at in the test of the order.
FIRST = (1000, 2500, 5000, 20000)
# A find is isolated without records of the species from 2 up to this many squares away.
RING = 5
WITH_BATCHES = "p.corrected OR p.batch"
RULES = ("listed", "far_2", "far_4", "far_6", "off_season", "alone")
LIST_RULES = ("listed", "far_2", "off_season")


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


def strata(table: pd.DataFrame) -> list[str]:
    """Compare within a species, and within one snapshot where a table holds more than one."""
    return [column for column in ("species", "snapshot") if column in table]


def compared(table: pd.DataFrame, flag: str) -> pd.DataFrame:
    """Per stratum the corrected records, how many are flagged and how many that would be."""
    by = strata(table)
    others = table[~table.corrected].groupby(by)[flag].mean()
    per = table[table.corrected].groupby(by)[flag].agg(["sum", "size"])
    per = per[per.index.isin(others.index)]
    return per.assign(base=others[per.index] * per["size"])


def within_species(table: pd.DataFrame, flag: str) -> tuple[float, float]:
    """Share flagged among corrected records, and among others of the same species mix."""
    per = compared(table, flag)
    return per["sum"].sum() / per["size"].sum(), per.base.sum() / per["size"].sum()


def interval(table: pd.DataFrame, flag: str, draws: int = 2000, seed: int = 1) -> np.ndarray:
    """95% interval of the ratio of the two shares, resampling species."""
    per = compared(table, flag).groupby(level="species").sum()
    pick = np.random.default_rng(seed).integers(0, len(per), (draws, len(per)))
    hits, base = per["sum"].to_numpy(), per.base.to_numpy()
    return np.quantile(hits[pick].sum(1) / base[pick].sum(1), [0.025, 0.975])


def write_past(
    db: duckdb.DuckDBPyConnection,
    data: Path,
    old: str = "snapshot2023",
    new: str = "obs/occurrence",
    changes: str = "changes",
    corrected: str = "p.corrected",
) -> None:
    """Tables with the snapshot's records under their old species, and the evidence they gave."""
    db.execute(f"""
        CREATE OR REPLACE TEMP TABLE past AS
        SELECT s.id, p.was AS species, {corrected} AS corrected, p.batch, p.change, s.photo,
          r.x, r.y, r.day_start AS day, r.expert, r.year::INT * 1000 + r.day_start AS visit
        FROM '{data}/{old}.parquet' s JOIN '{data}/{new}.parquet' o USING (id)
        JOIN '{data}/{changes}.parquet' p ON p.old = s.name AND p.new = o.name
        JOIN records r USING (id) WHERE r.day_start = r.day_end
    """)
    db.execute("""
        CREATE OR REPLACE TEMP TABLE known AS
        SELECT DISTINCT species, x, y, visit FROM past WHERE expert OR corrected
    """)
    db.execute("""
        CREATE OR REPLACE TEMP TABLE spots AS
        SELECT species, x, y, count(*) AS visits, min(visit) AS first FROM known GROUP BY ALL
    """)


def score(db: duckdb.DuckDBPyConnection) -> pd.DataFrame:
    """The corrected records and a sample of the others, with the rules each would have met."""
    rows = db.sql(f"""
        WITH old AS (
          SELECT * EXCLUDE change FROM past WHERE corrected OR (change = 'same'
            AND species IN (SELECT species FROM past WHERE corrected))
          QUALIFY corrected OR
            row_number() OVER (PARTITION BY species, corrected ORDER BY hash(id), id) <= {OTHERS})
        SELECT o.*, k.visit IS NOT NULL AS own,
          EXISTS (FROM elsewhere e WHERE e.species = o.species
            AND e.x BETWEEN o.x - 1 AND o.x + 1 AND e.y BETWEEN o.y - 1 AND o.y + 1) AS supported
        FROM old o LEFT JOIN known k USING (species, x, y, visit)
    """).df()
    spots = db.sql("SELECT * FROM spots SEMI JOIN (FROM past WHERE corrected) USING (species)").df()
    days = db.sql("""SELECT species, visit % 1000 AS day, count(*) AS n
        FROM known SEMI JOIN (FROM past WHERE corrected) USING (species) GROUP BY ALL""").df()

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


def in_order(table: pd.DataFrame, by: str = "weighed") -> pd.DataFrame:
    # The list has no only records of a species, which have no distance, nor any this near.
    table = table[np.isfinite(table.km) & (table.squares >= 2)]
    table = table.assign(weighed=lambda t: t.km * np.log1p(t.known))
    return table.sort_values([by, "id"], ascending=[False, True])


def found_first(table: pd.DataFrame) -> list[list]:
    """Corrected records among the first ones, in the order of the list, by distance and at random.

    All three draw from the records far enough for the list. A random draw from everything would
    credit the order with what the rule itself does.

    The list weighs the distance by the number of known records of the species, as in ``build``.
    """
    listed, plain = (in_order(table, by).corrected.cumsum().to_numpy() for by in ("weighed", "km"))
    far = in_order(table).corrected.mean()
    return [
        [
            n,
            int(listed[n - 1]),
            int(plain[n - 1]),
            round(float(n * far), 1),
        ]
        for n in FIRST
        if n <= len(listed)
    ]


def order_test(db: duckdb.DuckDBPyConnection) -> dict:
    """Would the first photo records of the snapshot have been the ones renamed later?"""
    wanted = "photo AND (corrected OR change = 'same')"
    # A second visit in the same square means the distance is 0, so those cannot come first.
    rows = db.sql(f"""
        SELECT p.* FROM past p LEFT JOIN spots s USING (species, x, y)
        WHERE {wanted} AND coalesce(s.visits, 0) < 2
    """).df()
    counts = f"SELECT count(*), count(*) FILTER (corrected) FROM past WHERE {wanted}"
    everything, corrected = db.sql(counts).fetchall()[0]
    spots = db.sql("SELECT * FROM spots").df()
    table = distances(rows, spots)
    table["known"] = table.species.map(spots.groupby("species").visits.sum())
    first = found_first(table)
    # Renames come with an expert's approval, so this says little about records without one.
    unjudged = db.sql(f"{counts} AND NOT expert").fetchall()[0]
    judged = int(in_order(table).head(FIRST[0]).expert.sum())
    return {
        "records": everything,
        "corrected": corrected,
        "first": first,
        "judged": judged,
        "unjudged": unjudged,
    }


def company(db: duckdb.DuckDBPyConnection, table: pd.DataFrame) -> dict:
    """Among isolated finds: was the species also seen in or beside the square on another visit?

    Isolated means no record in the squares 2 to ``RING`` away, whatever became of it. Distance to
    records approved or renamed since would drop finds whose neighbours were renamed with them.
    """
    db.register("scored", table[["id", "species", "x", "y"]])
    near = db.sql(f"""
        WITH seen AS (SELECT species, x, y, count(DISTINCT visit) AS visits FROM past GROUP BY ALL),
        around AS (
          SELECT r.id, s.visits, greatest(abs(s.x - r.x), abs(s.y - r.y)) AS away
          FROM scored r JOIN seen s ON s.species = r.species
            AND s.x BETWEEN r.x - {RING} AND r.x + {RING}
            AND s.y BETWEEN r.y - {RING} AND r.y + {RING})
        SELECT id, sum(visits) > 1 AS beside FROM around GROUP BY id HAVING max(away) <= 1
    """).df()
    return summarise(table.merge(near, on="id"), ("beside",))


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


def still_automatic(tables: dict[str, pd.DataFrame]) -> dict:
    """Renamed records without an expert's approval today, against all others of their species.

    The others keep their expert approvals. Those approved automatically under their old name are
    rarely far from known places, so against them alone the ratio would be several times as high.
    A record in more than one snapshot counts once, in the first.
    """
    table = pd.concat([t.assign(snapshot=name) for name, t in tables.items()])
    others = table[~table.corrected]
    cases = table[table.corrected & ~table.expert].drop_duplicates("id")
    cases = cases.merge(others[strata(table)].drop_duplicates())
    result = summarise(pd.concat([others, cases]), LIST_RULES)
    return result | {"photo": int(cases.photo.sum())}


def main(data: Path) -> None:
    db = connect(data / "obs", data / "taxa.parquet")
    view_elsewhere(db, data)
    write_past(db, data)
    table = score(db)
    groups = db.sql('SELECT species, any_value("group") AS name FROM names GROUP BY 1').df()
    table["group"] = table.species.map(groups.set_index("species").name).fillna("other")
    table.to_parquet(data / "backtest.parquet")
    result = summarise(table, RULES)
    # An expert looked at both sides here, so it does not matter which records draw attention.
    result["judged"] = summarise(table[table.expert], RULES)
    result["photo"] = summarise(table[table.photo], RULES)
    result["order"] = order_test(db)
    result["company"] = company(db, table)
    # Changes made 20 times or more also hold real mix-ups. Apart, or the others hide them.
    write_past(db, data, corrected=WITH_BATCHES)
    wider = score(db)
    result["with_batches"] = summarise(wider, ("listed",))
    result["batches"] = summarise(wider[wider.batch | ~wider.corrected], ("listed",))
    # The order was chosen on the renames above, so it is judged on those of the year before.
    write_past(db, data, "snapshot2022", "snapshot2023", "changes2022to2023")
    result["before"] = summarise(score(db), LIST_RULES)
    result["order_before"] = order_test(db)
    write_past(db, data, "snapshot2022", changes="changes2022")
    earliest = score(db)
    # The latest renames, closest to approval today. They overlap with the first set.
    write_past(db, data, "snapshot2025", changes="changes2025")
    latest = score(db)
    result["recent"] = summarise(latest, LIST_RULES) | {"order": order_test(db)}
    result["automatic"] = still_automatic({"2022": earliest, "2023": table, "2025": latest})
    result["automatic"]["latest"] = still_automatic({"2025": latest})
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
