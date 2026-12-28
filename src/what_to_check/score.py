"""Turn the answers experts downloaded from the site into an error rate per group.

Run as: python -m what_to_check.score data/audit.parquet answers/*.csv
"""

from __future__ import annotations

import sys
from io import StringIO
from pathlib import Path

import pandas as pd

from what_to_check.audit import ANSWERS, estimate, settle

# Fixed before anyone sent answers. People state their level themselves.
LEVELS = {"validator": True, "good": True, "some": False}


def read_answers(path: Path) -> pd.DataFrame:
    """One downloaded file, also after Dutch Excel saved it with its own marks and dates."""
    raw = path.read_bytes()
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw.decode("cp1252")
    header = text.partition("\n")[0]
    table = pd.read_csv(StringIO(text), sep=";" if ";" in header else ",", dtype={"archive": str})
    if "archive" not in table:
        raise ValueError(f"{path.name} is not a file with answers from the site")
    dutch = r"^(\d{1,2})-(\d{1,2})-(\d{4})$"
    return table.assign(
        archive=table.archive.str.replace(
            dutch, lambda date: f"{date[3]}-{date[2]:0>2}-{date[1]:0>2}", regex=True
        )
    )


def score(audit: pd.DataFrame, files: list[pd.DataFrame]) -> pd.DataFrame:
    """One row per group. ``files`` holds the downloaded answers, one table per person.

    ``unsure_wrong`` is the rate if every record without an agreed answer were wrong.

    Only answers of people who validate the group or know it well count.
    """
    answers = pd.concat(files, ignore_index=True)
    if not set(answers.answer) <= ANSWERS or not set(answers.id) <= set(audit.id):
        raise ValueError("the answers do not belong to this sample")
    if "level" not in answers or not set(answers.level) <= set(LEVELS):
        raise ValueError("a file has no known level for who answered")
    if answers.archive.nunique() != 1:
        raise ValueError("the answers come from different archives")
    rows = audit.merge(settle(answers[answers.level.map(LEVELS)])[["id", "answer"]], on="id")
    if rows.empty:
        raise ValueError("nobody who answered knows the group well")
    result = []
    for group, mine in rows.groupby("group"):
        sizes = {"high": int(mine.size_high.iloc[0]), "rest": int(mine.size_rest.iloc[0])}
        drawn = int((audit.group == group).sum())
        worst = estimate(mine.replace({"answer": {"unsure": "wrong"}}), sizes)["rate"]
        row = {"group": group, "drawn": drawn, **estimate(mine, sizes), "unsure_wrong": worst}
        result.append(row)
    return pd.DataFrame(result)


if __name__ == "__main__":
    tables = [read_answers(Path(path)) for path in sys.argv[2:]]
    print(score(pd.read_parquet(Path(sys.argv[1])), tables).to_string(index=False))
