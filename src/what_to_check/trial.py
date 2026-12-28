"""Does the list get records reviewed? One in five ordinary finds on it is held back at random.

Experts look at unusual records anyway, so approvals after the site went live prove nothing on
their own. The held-back ones show what happens without the list. A find is a species in a square:
its records share a card, so they are shown or held back together. Red List and invasive species
and records in the sample are always shown. The draw follows from the name and the square alone,
so anyone can repeat it.

``start`` keeps the finds of the archive the trial began with, and the site is built from that file.
``result`` compares both parts in a later archive, on the share of finds that were settled: an
expert approved a record, or a record left the archive, which holds approved records only. A
rejected record leaves, but so does one its observer deletes. That happens in both parts. Only the
records that stood out at the start count, not others of the species in that square.

The first archive that Observation.org itself publishes with a file date in 2028 decides. The list
helps if the whole 95% interval of the difference in settled finds lies above zero. Without such an
archive by 1 July 2028, or if a record of the trial has a status there other than `Approved |
Automated` or one starting with `Approved | Expert`, the trial ends undecided. Earlier looks, and
approval alone, are for information only.

SHA-256 of the frozen start file, data/trial.parquet:
3e06ae55f1c8f5d1d52852206959f58fca88097b1e501ef283f355d793be076f

Run as: python -m what_to_check.trial start data
        python -m what_to_check.trial result data/trial.parquet data/obs/occurrence.parquet
"""

from __future__ import annotations

import json
import sys
from math import sqrt
from pathlib import Path

import duckdb

from what_to_check.audit import wilson
from what_to_check.status import AUTOMATIC, EXPERT

HELD_SHARE = 5
# Needs the tables ``candidates`` and ``audit``.
FINDS = f"""
    SELECT species, x, y, list(id ORDER BY id) AS ids,
      ('0x' || left(sha256(concat_ws('|', species, x, y)), 8))::BIGINT % {HELD_SHARE} = 0 AS held
    FROM candidates WHERE far OR off_season GROUP BY species, x, y
    HAVING count(red_list) = 0
      AND NOT bool_or(invasive OR id IN (SELECT id FROM audit))
    ORDER BY species, x, y
"""


def start(data: Path) -> dict[str, int]:
    out = data / "trial.parquet"
    if out.exists():
        raise FileExistsError(f"{out} holds the start of the trial and must not change")
    db = duckdb.connect()
    for name in ("candidates", "audit"):
        db.execute(f"CREATE VIEW {name} AS FROM '{data}/{name}.parquet'")
    db.sql(FINDS).write_parquet(str(out))
    return dict(db.sql(f"SELECT held, count(*) FROM '{out}' GROUP BY 1").fetchall())


def difference(shown: tuple[int, int], held: tuple[int, int]) -> dict:
    """Share among the shown and the held-back finds, and the difference with a 95% interval."""
    (a, n), (b, m) = shown, held
    p, q, (p_low, p_high), (q_low, q_high) = a / n, b / m, wilson(a, n), wilson(b, m)
    low = p - q - sqrt((p - p_low) ** 2 + (q_high - q) ** 2)
    high = p - q + sqrt((p_high - p) ** 2 + (q - q_low) ** 2)
    return {"shown": [a, n], "held": [b, m], "difference": [p - q, low, high]}


def result(trial: Path, later: Path) -> dict:
    unknown = duckdb.sql(f"""SELECT DISTINCT status FROM '{later}'
        WHERE id IN (SELECT unnest(ids) FROM '{trial}')
          AND ({EXPERT} OR {AUTOMATIC}) IS NOT TRUE""").fetchall()
    if unknown:
        raise ValueError(f"The archive has statuses this comparison does not know: {unknown}")
    rows = duckdb.sql(f"""
        WITH records AS (SELECT held, species, x, y, unnest(ids) AS id FROM '{trial}'),
          finds AS (SELECT held, bool_or(coalesce({EXPERT}, false)) AS approved,
            bool_or(status IS NULL) AS gone
            FROM records LEFT JOIN '{later}' USING (id) GROUP BY held, species, x, y)
        SELECT held, count(*) FILTER (approved OR gone), count(*) FILTER (approved), count(*)
        FROM finds GROUP BY held
    """).fetchall()
    parts = {held: counts for held, *counts in rows}
    found = {
        name: difference(*((parts[held][i], parts[held][2]) for held in (False, True)))
        for i, name in enumerate(("settled", "approved"))
    }
    return found | {"helps": found["settled"]["difference"][1] > 0}


if __name__ == "__main__":
    if sys.argv[1] == "start":
        print(start(Path(sys.argv[2])))
    else:
        print(json.dumps(result(Path(sys.argv[2]), Path(sys.argv[3])), indent=1))
