"""Write the data files the website reads.

Run as: python -m what_to_check.build data site/data 2026-12-22
"""

from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

import duckdb
import numpy as np
import pandas as pd

from what_to_check.field_season import species_seasons
from what_to_check.names import view_elsewhere
from what_to_check.places import read_places
from what_to_check.references import build_references_json
from what_to_check.spread import new_squares
from what_to_check.status import connect

# Periods of 10 days in a year, the last one a few days longer.
PERIODS = 36
# Squares of one threatened or invasive species that may lead the list.
LEAD = 3
# The archive misspells one family and gives a subfamily for another.
FAMILIES = {"Argyrestidae": "Argyresthiidae", "Dasypodainae": "Melittidae"}


def dump(path: Path, value) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")))


def clean(value):
    return None if pd.isna(value) else value


def species_rows(frame: pd.DataFrame) -> list[list]:
    """Name, Dutch name, Red List category and invasive flag, in the order of the frame."""
    rows = frame[["species", "dutch", "red_list", "invasive"]].itertuples(index=False)
    return [[r.species, clean(r.dutch), clean(r.red_list), int(r.invasive)] for r in rows]


def steps(squares: list[int]) -> list[int]:
    """Sorted square numbers as the step from each to the next, which is shorter to send."""
    return [int(b - a) for a, b in zip([0, *squares], squares, strict=False)]


def square_table(db: duckdb.DuckDBPyConnection) -> pd.DataFrame:
    """Every square with its most common province, numbered from 0."""
    squares = db.sql("""
        SELECT x, y, mode(province ORDER BY province) AS province, count(*) AS n FROM records
        GROUP BY x, y ORDER BY y DESC, x
    """).df()
    squares["square"] = range(len(squares))
    return squares


def write_groups(db: duckdb.DuckDBPyConnection, out: Path) -> dict[str, dict]:
    """Per group: species known per square, and each species resting on automatic approval."""
    summary, by_square, found = {}, [], []
    totals_all: dict[int, list[int]] = {}
    lone_names = [
        r[0] for r in db.sql("SELECT DISTINCT species FROM cells WHERE expert = 0").fetchall()
    ]
    seasons = species_seasons(db, lone_names)
    for (group,) in db.sql('SELECT DISTINCT "group" FROM cells ORDER BY 1').fetchall():
        mine = db.execute(
            """SELECT c.*, s.square, coalesce(f.far, false) AS far,
              e.species IS NOT NULL AS elsewhere, coalesce(n.id, 0) AS newest
            FROM cells c JOIN squares s USING (x, y) LEFT JOIN far f USING (species, x, y)
            LEFT JOIN newest n USING (species, x, y)
            LEFT JOIN near_elsewhere e USING (species, x, y)
            WHERE "group" = ? ORDER BY species, square""",
            [group],
        ).df()
        lone = mine[mine.expert == 0]
        species = lone.drop_duplicates("species").reset_index(drop=True)
        number = {name: i for i, name in enumerate(species.species)}
        totals = mine.groupby("square").size()
        listed = mine[mine.red_list.notna()].groupby("square").size()
        dump(
            out / "g" / f"{group}.json",
            {
                "species": species_rows(species),
                "season": [seasons.get(name, "") for name in species.species],
                "totals": [[int(s), int(n), int(listed.get(s, 0))] for s, n in totals.items()],
                "lone": [
                    [number[r.species], int(r.square), int(r.auto_photo), int(r.auto_no_photo)]
                    + [int(r.far) + 2 * int(r.elsewhere), int(r.newest)]
                    + ([] if r.auto_photo else [int(r.last_year)])
                    for r in lone.itertuples()
                ],
            },
        )
        # Where experts approved these species, for the map of one species.
        approved = mine[mine.expert > 0].groupby("species").square.agg(list)
        dump(
            out / "e" / f"{group}.json",
            [steps(approved.get(s, [])) for s in number],
        )
        found += [[*row[:2], group] for row in species_rows(species)]
        for square, n in totals.items():
            row = totals_all.setdefault(int(square), [0, 0])
            row[0] += int(n)
            row[1] += int(listed.get(square, 0))
        # One count per combination of the three filters on the map, numbered by their bits.
        no_photo = lone.auto_photo == 0
        bits = lone.red_list.notna() + 2 * ~lone.elsewhere.astype(bool) + 4 * no_photo
        counts = pd.DataFrame(
            {n: lone.square[(bits & n) == n].value_counts() for n in range(8)}, dtype=float
        )
        for square, row in counts.fillna(0).astype(int).sort_index().iterrows():
            by_square.append([int(square), group, *map(int, row)])
        summary[group] = {"cells": len(mine), "lone": len(lone), "far": int(lone.far.sum())}
        summary[group]["elsewhere"] = int(lone.elsewhere.sum())
        summary[group]["red"] = int(lone.red_list.notna().sum())
        summary[group]["no_photo"] = int(no_photo.sum())
    # Whoever looks for a vulnerable species learns why it is not on the map. Names only.
    vulnerable = db.sql("""SELECT species, any_value(dutch), NULL FROM records
        WHERE shielded IS NOT NULL GROUP BY 1 ORDER BY 1""").fetchall()
    dump(out / "species.json", found + vulnerable)
    names = list(summary)
    dump(
        out / "g" / "all.json",
        {
            "totals": [[square, *row] for square, row in sorted(totals_all.items())],
            "by": [[square, names.index(group), *counts] for square, group, *counts in by_square],
        },
    )
    return summary


def turns(rows: pd.DataFrame) -> np.ndarray:
    """When each record comes up: 0 for the first unusual square of a threatened or invasive
    species, then 1 and so on. ``LEAD`` is for records outside the season, a stronger sign of a
    later rename than distance in the backtest, and ``LEAD + 1`` for the rest. Squares outside
    every province come last: common migrants at sea are far from any approval, but seldom a
    mistake.

    ``rows`` is in order. Taking turns keeps one species from filling the first cards.
    """
    unusual = (rows.red_list.notna() | rows.invasive) & (rows.far | rows.off_season)
    spots = rows.loc[unusual, ["species", "x", "y"]].drop_duplicates()
    spots["turn"] = spots.groupby("species").cumcount()
    turn = rows[["species", "x", "y"]].merge(spots, how="left").turn
    rest = np.where(rows.off_season, LEAD, LEAD + 1)
    turn = turn.where(unusual.to_numpy() & (turn < LEAD), rest)
    return turn.where(rows.province.notna().to_numpy(), LEAD + 2).to_numpy()


def write_check(
    db: duckdb.DuckDBPyConnection, out: Path, data: Path | None = None
) -> dict[str, int]:
    """The unusual records, and those that could confirm a Red List species in its square.

    A few squares of each threatened or invasive species come first, in turn, then those
    outside the season, then the most remote, weighed by how well experts know the species: a far
    find says more if there are many records to be far from.
    Finds held back for the trial are left out, here and in the links on the map.
    The order ignores other sources: in the test on renamed records their absence said little.
    """
    rows = db.sql("""
        SELECT c.* REPLACE (s.province AS province), s.square, p.photo, p.licence, e.sources,
          e.dataset, e.last_year AS seen, o.life_stage
        FROM candidates c ANTI JOIN held USING (species, x, y)
        JOIN squares s USING (x, y) JOIN photo p USING (id)
        LEFT JOIN near_elsewhere e USING (species, x, y) JOIN occurrence o USING (id)
        WHERE far OR off_season OR gap
        ORDER BY far DESC, km * ln(1 + known) DESC, id
    """).df()
    rows = rows.iloc[turns(rows).argsort(kind="stable")].reset_index(drop=True)
    species = rows.drop_duplicates("species").reset_index(drop=True)
    number = {name: i for i, name in enumerate(species.species)}
    sources = sorted(rows.dataset.dropna().unique())
    stages = sorted(rows.life_stage.dropna().unique())
    licences = sorted(rows.licence.unique())
    titles = dict(db.sql("SELECT dataset, title FROM datasets").fetchall())
    records = [
        [int(r.id), number[r.species], int(r.square), int(r.year), int(r.day)]
        + [round(r.km) if r.far else 0, int(r.off_season) + 2 * int(r.gap)]
        + [int(r.photo), licences.index(r.licence)]
        + [stages.index(r.life_stage) if pd.notna(r.life_stage) else -1]
        # Number of other sources nearby, the one seen last there, and in which year.
        + (
            [int(r.sources), sources.index(r.dataset), clean(r.seen) and int(r.seen)]
            if pd.notna(r.sources)
            else []
        )
        for r in rows.itertuples()
    ]
    # Per find the latest older museum specimen in the square or a neighbour, for a second photo.
    specimens = db.sql("""
        WITH finds AS (SELECT species, x, y, square, min(year) AS first FROM rows GROUP BY ALL)
        SELECT species, square, max(collected) AS collected,
          arg_max(unit, (collected, unit)) AS unit
        FROM finds JOIN near_specimen USING (species, x, y) WHERE collected < first
        GROUP BY ALL ORDER BY ALL
    """).df()
    family = dict(
        db.sql("""
            SELECT species, mode(family) FROM occurrence JOIN names USING (name) GROUP BY species
        """).fetchall()
    )
    dump(
        out / "check.json",
        {
            "species": species_rows(species),
            "groups": species.group.tolist(),
            "families": [FAMILIES.get(family[name], family[name]) for name in species.species],
            "known": [int(n) for n in species.known],
            "sources": [[key, titles[key]] for key in sources],
            "stages": stages,
            "licences": licences,
            "specimens": {
                f"{number[r.species]},{int(r.square)}": [r.unit, int(r.collected)]
                for r in specimens.itertuples()
            },
            "records": records,
        },
    )
    write_known(db, species, out)
    refs_path = data / "references.parquet" if data is not None else None
    if refs_path is not None and refs_path.exists():
        needed = [(r[1], r[9], r[4]) for r in records]
        dump(
            out / "references.json",
            build_references_json(
                pd.read_parquet(refs_path), species.species.tolist(), stages, needed
            ),
        )
    unusual = rows[rows.far | rows.off_season]
    held = db.sql("SELECT count(*) FILTER (held), count(*) FROM trial").fetchall()[0]
    return {
        "unusual": len(unusual),
        "gap": int(rows.gap.sum()),
        "held": held,
        "specimens": len(specimens.drop_duplicates(["species", "square"])),
    }


def write_known(db: duckdb.DuckDBPyConnection, species: pd.DataFrame, out: Path) -> None:
    """Where and when experts approved each listed species: squares, and records per 10 days."""
    db.register("listed", species[["species"]])
    where = db.sql("""
        SELECT species, square FROM cells JOIN squares USING (x, y) JOIN listed USING (species)
        WHERE expert > 0 ORDER BY ALL
    """).df()
    when = db.sql(f"""
        SELECT species, least((day_start - 1) // 10, {PERIODS - 1}) AS period, count(*) AS n
        FROM records JOIN listed USING (species) WHERE expert AND day_start = day_end GROUP BY ALL
    """).df()
    places = where.groupby("species").square.agg(list)
    counts = when.pivot(index="species", columns="period", values="n")
    counts = counts.reindex(columns=range(PERIODS)).fillna(0).astype(int)
    rows = []
    for name in species.species:
        by_period = counts.loc[name].tolist() if name in counts.index else [0] * PERIODS
        rows.append([steps(places.get(name, [])), by_period])
    dump(out / "known.json", rows)


def write_sources(db: duckdb.DuckDBPyConnection, out: Path) -> None:
    """Credit every other source that the site counted as support for a species and square."""
    rows = db.sql("""
        WITH used AS (SELECT DISTINCT e.dataset
            FROM elsewhere e JOIN cells c ON c.species = e.species AND c.expert = 0
              AND e.x BETWEEN c.x - 1 AND c.x + 1 AND e.y BETWEEN c.y - 1 AND c.y + 1)
        SELECT dataset, title, regexp_extract(doi, '^[^+]*[^+.]') AS doi, license
        FROM datasets JOIN used USING (dataset)
        ORDER BY lower(title), dataset
    """).fetchall()
    dump(out / "sources.json", rows)


def write_audit(db: duckdb.DuckDBPyConnection, out: Path) -> dict[str, int]:
    """A checklist per group. It leaves out which records were drawn as high risk."""
    sizes = {}
    rows = db.sql("""SELECT a.*, p.photo, p.licence FROM audit a JOIN photo p USING (id)""").df()
    # The draw is already in random order, and the join must not change that.
    order = db.sql("SELECT id FROM audit").df().id
    rows = rows.set_index("id").loc[[i for i in order if i in set(rows.id)]].reset_index()
    for group, mine in rows.groupby("group"):
        dump(
            out / "audit" / f"{group}.json",
            [
                [int(r.id), r.species, clean(r.dutch), int(r.photo), r.licence]
                for r in mine.itertuples()
            ],
        )
        sizes[group] = len(mine)
    return sizes


def main(data: Path, out: Path, archive: str) -> None:
    db = connect(data / "obs", data / "taxa.parquet")
    # A square on the map can stand for a single record, so vulnerable species are left out whole.
    db.execute(f"""
        CREATE TABLE cells AS FROM '{data}/cells.parquet'
        ANTI JOIN (FROM '{data}/taxa.parquet' WHERE shielded IS NOT NULL) USING (species)
    """)
    db.execute(f"CREATE VIEW candidates AS SELECT * FROM '{data}/candidates.parquet'")
    # Far means no expert-approved record in the square or its eight neighbours.
    db.execute("""
        CREATE TABLE far AS
        WITH near AS (SELECT DISTINCT species, x + dx AS x, y + dy AS y
          FROM cells, range(-1, 2) a(dx), range(-1, 2) b(dy) WHERE expert > 0)
        SELECT species, x, y, true AS far FROM cells ANTI JOIN near USING (species, x, y)
    """)
    for name in ("audit", "datasets"):
        db.execute(f"CREATE TABLE {name} AS SELECT * FROM '{data}/{name}.parquet'")
    # From the frozen start: a new archive or sample must not release or add a find.
    db.execute(f"CREATE TABLE trial AS SELECT species, x, y, held FROM '{data}/trial.parquet'")
    db.execute("CREATE TABLE held AS SELECT species, x, y FROM trial WHERE held")
    # One record with a photo to open per species and square without an expert. Finds held back
    # get none.
    db.execute("""
        CREATE TABLE newest AS
        SELECT species, x, y, arg_max(id, (year, day_start, id)) AS id FROM records
        SEMI JOIN (FROM cells WHERE expert = 0) c USING (species, x, y)
        ANTI JOIN held USING (species, x, y)
        WHERE photos > 0 GROUP BY ALL
    """)
    db.execute(f"CREATE VIEW occurrence AS SELECT * FROM '{data}/obs/occurrence.parquet'")
    db.execute(f"""
        CREATE TABLE photo AS SELECT id, min(photo) AS photo, arg_min(licence, photo) AS licence
        FROM '{data}/photos.parquet' GROUP BY id
    """)
    # What the other sources have in the square or its neighbours.
    view_elsewhere(db, data)
    db.execute("""
        CREATE TABLE near_elsewhere AS
        SELECT species, x + dx AS x, y + dy AS y,
          count(DISTINCT dataset) AS sources,
          arg_max(dataset, coalesce(last_year, 0)) AS dataset, max(last_year) AS last_year
        FROM elsewhere, range(-1, 2) a(dx), range(-1, 2) b(dy)
        GROUP BY 1, 2, 3
    """)
    db.execute(f"""
        CREATE TABLE near_specimen AS
        SELECT species, unit, year AS collected, x + dx AS x, y + dy AS y
        FROM '{data}/specimens.parquet', range(-1, 2) a(dx), range(-1, 2) b(dy)
    """)
    squares = square_table(db)
    db.register("squares", squares)
    # Built beside the old data, which stays in place when a step fails.
    final, out = out, out.with_name(f"{out.name}.new")
    shutil.rmtree(out, ignore_errors=True)
    groups = write_groups(db, out)
    checks = write_check(db, out, data)
    write_sources(db, out)
    audit = write_audit(db, out)
    years = db.sql(f"""
        SELECT year, count(*) AS photos, count(*) FILTER (status = 'Approved | Automated') AS auto
        FROM '{data}/obs/occurrence.parquet' JOIN '{data}/obs/media.parquet' USING (id)
        WHERE year >= 2012 GROUP BY 1 ORDER BY 1
    """).fetchall()
    totals = db.sql(f"""
        SELECT count(*), count(*) FILTER (status = 'Approved | Automated'), count(m.id),
          count(m.id) FILTER (status = 'Approved | Automated')
        FROM '{data}/obs/occurrence.parquet' LEFT JOIN '{data}/obs/media.parquet' m USING (id)
    """).fetchall()[0]
    provinces = sorted(squares.province.dropna().unique())
    species = {
        row[0].lower() for row in db.sql("SELECT DISTINCT dutch FROM records").fetchall() if row[0]
    }
    dump(out / "places.json", read_places(data / "lists/cities500.zip", species))
    dump(
        out / "meta.json",
        {
            "archive": archive,
            "totals": dict(zip(("records", "auto", "photos", "auto_photos"), totals, strict=True)),
            "checks": checks,
            "years": years,
            "groups": groups,
            "audit": audit,
            "backtest": json.loads((data / "backtest.json").read_text()),
            "swaps": json.loads((data / "swaps.json").read_text()),
            "abroad": json.loads((data / "abroad.json").read_text()),
            "followup": json.loads((data / "followup.json").read_text()),
            "training": json.loads((data / "training.json").read_text()),
            "caution": json.loads((data / "caution.json").read_text()),
            "revisit": json.loads((data / "revisit.json").read_text()),
            "field_season": json.loads((data / "field_season.json").read_text()),
            "photo_test": json.loads((data / "photo_test.json").read_text()),
            "rarity": json.loads((data / "rarity.json").read_text()),
            **(
                {"phenology": json.loads((data / "phenology.json").read_text())}
                if (data / "phenology.json").exists()
                else {}
            ),
            "second_look": json.loads((data / "second_look.json").read_text()),
            "spread": new_squares(db, int(archive[:4]) - 1),
            "provinces": provinces,
            "squares": [
                [int(r.x), int(r.y), provinces.index(r.province) if pd.notna(r.province) else -1]
                for r in squares.itertuples()
            ],
        },
    )
    shutil.rmtree(final, ignore_errors=True)
    out.rename(final)


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3])
