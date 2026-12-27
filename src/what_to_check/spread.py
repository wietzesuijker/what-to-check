"""How often does a species reach a new map square without an expert approving any record?

Old squares had more years to collect an expert's approval. So a square counts as approved here
only if an expert approved a record from the year the species was first recorded there.
"""

from __future__ import annotations

import duckdb

FIRST_YEAR = 2012
# Groups with fewer new photo squares than this in the last full year are left out of the table.
MIN_NEW = 1000
# Species are listed on their new squares from this year on.
SINCE = 2021


def new_squares(db: duckdb.DuckDBPyConnection, last_year: int) -> dict[str, list]:
    """Per year, and per group and year with a photo: new squares, and those without an expert."""
    db.execute("""
        CREATE OR REPLACE TEMP TABLE first_seen AS
        WITH dated AS (SELECT species, "group", dutch, x, y, year, expert,
            photos > 0 AS photo,
            min(year) OVER (PARTITION BY species, x, y) AS first FROM records)
        SELECT species, any_value("group") AS "group", any_value(dutch) AS dutch, x, y, first,
          bool_or(expert) AS expert_ever, bool_or(photo) FILTER (year = first) AS photo,
          bool_or(expert) FILTER (year = first) AS expert
        FROM dated GROUP BY species, x, y, first
    """)
    years = db.execute(
        """SELECT first, count(*), count(*) FILTER (NOT expert), count(*) FILTER (photo),
            count(*) FILTER (photo AND NOT expert) FROM first_seen
          WHERE first BETWEEN ? AND ? GROUP BY 1 ORDER BY 1""",
        [FIRST_YEAR, last_year],
    ).fetchall()
    groups = db.execute(
        """SELECT "group", first, count(*), count(*) FILTER (NOT expert) FROM first_seen
          WHERE photo AND first IN (2017, 2021, $last)
            AND "group" IN (SELECT "group" FROM first_seen
            WHERE photo AND first = $last GROUP BY 1 HAVING count(*) >= $least)
          GROUP BY ALL ORDER BY 1, 2""",
        {"last": last_year, "least": MIN_NEW},
    ).fetchall()
    species = db.execute(
        """SELECT species, any_value(dutch), any_value("group"), count(*),
            count(*) FILTER (NOT expert_ever) AS lone
          FROM first_seen WHERE first BETWEEN ? AND ?
          GROUP BY 1 HAVING lone * 2 >= count(*) ORDER BY lone DESC, 1 LIMIT 10""",
        [SINCE, last_year],
    ).fetchall()
    return {"years": years, "groups": groups, "species": species}
