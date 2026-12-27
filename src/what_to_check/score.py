"""Turn the answers experts downloaded from the site into an error rate per group.

Run as: python -m what_to_check.score data/audit.parquet answers/*.csv
"""

from __future__ import annotations

import sys
from pathlib import Path

import pandas as pd

from what_to_check.audit import ANSWERS, estimate, settle


def score(audit: pd.DataFrame, files: list[pd.DataFrame]) -> pd.DataFrame:
    """One row per group. ``files`` holds the downloaded answers, one table per expert."""
    answers = pd.concat(files, ignore_index=True)
    if not set(answers.answer) <= ANSWERS or not set(answers.id) <= set(audit.id):
        raise ValueError("the answers do not belong to this sample")
    if answers.archive.nunique() != 1:
        raise ValueError("the answers come from different archives")
    rows = audit.merge(settle(answers)[["id", "answer"]], on="id")
    result = []
    for group, mine in rows.groupby("group"):
        sizes = {"high": int(mine.size_high.iloc[0]), "rest": int(mine.size_rest.iloc[0])}
        drawn = int((audit.group == group).sum())
        result.append({"group": group, "drawn": drawn, **estimate(mine, sizes)})
    return pd.DataFrame(result)


if __name__ == "__main__":
    tables = [pd.read_csv(path) for path in sys.argv[2:]]
    print(score(pd.read_parquet(Path(sys.argv[1])), tables).to_string(index=False))
