"""Do automatic approvals stay off moths that a photo seldom settles?

``python -m what_to_check.difficulty data`` reads the identification difficulty that the British
National Moth Recording Scheme gives each species, from a clone of
https://github.com/BiologicalRecordsCentre/record-cleaner-rules in ``data/raw/record-cleaner/r``
(commit eef4192). That repository states no licence, so only totals are kept.
"""

import csv
import json
import sys
from pathlib import Path

import duckdb
import numpy as np
import pandas as pd

GRADES = "raw/record-cleaner/r/rules_as_csv/Butterfly Conservation/NMRS/id_difficulty.csv"
HARD = 4  # "can only be identified following critical assessment often involving dissection"
EASY = (1, 2)  # code 3 also stands for scarce in Britain
NEAREST = 25
DRAWS = 4000
SEED = 20261228


def count(moths: pd.DataFrame) -> dict:
    """Totals of the hard species, and how many easy ones as rarely recorded were ever approved
    automatically with a photo. ``moths`` has species, code, photo, no_photo and expert."""
    known = np.log1p(moths.photo + moths.no_photo + moths.expert)
    hard, easy = moths.code == HARD, moths.code.isin(EASY)
    gap = np.abs(known[hard].to_numpy()[:, None] - known[easy].to_numpy())
    near = np.argsort(gap, axis=1, kind="stable")[:, :NEAREST]
    pick = np.random.default_rng(SEED).integers(near.shape[1], size=(DRAWS, len(near)))
    ever = (moths.photo[easy] > 0).to_numpy()[near[np.arange(len(near)), pick]].sum(axis=1)
    sums = moths[hard][["photo", "no_photo", "expert"]].sum()
    return {
        "species": int(hard.sum()),
        **{name: int(n) for name, n in sums.items()},
        "species_with": int((moths.photo[hard] > 0).sum()),
        "alike": [int(n) for n in np.percentile(ever, [50, 2.5, 97.5])],
    }


def main(data: Path) -> None:
    with (data / GRADES).open(encoding="utf-8-sig") as file:
        rows = [(row["taxon"].strip(), int(row["code"])) for row in csv.DictReader(file)]
    db = duckdb.connect()
    db.register("grades", pd.DataFrame(rows, columns=["name", "code"]))
    # A species that carries two grades under two names is left out.
    moths = db.sql(f"""
        WITH graded AS (
            SELECT species, min(code) AS code FROM grades JOIN '{data}/taxa.parquet' USING (name)
            WHERE shielded IS NULL GROUP BY species HAVING min(code) = max(code)
        )
        SELECT species, code, sum(auto_photo) AS photo, sum(auto_no_photo) AS no_photo,
          sum(expert) AS expert
        FROM '{data}/cells.parquet' JOIN graded USING (species)
        WHERE "group" = 'moths' GROUP BY ALL ORDER BY species
    """).df()
    result = count(moths)
    (data / "difficulty.json").write_text(json.dumps(result))
    print(result)


if __name__ == "__main__":
    main(Path(sys.argv[1]))
