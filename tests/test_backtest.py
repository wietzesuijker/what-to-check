import numpy as np
import pandas as pd

from what_to_check import backtest


def test_a_record_cannot_vouch_for_itself():
    known = pd.DataFrame(
        [("a", 0, 0, 1), ("a", 5, 0, 2), ("a", 9, 0, 3), ("a", 9, 0, 4), ("b", 0, 0, 1)],
        columns=["species", "x", "y", "visit"],
    )
    spots = known.groupby(["species", "x", "y"], as_index=False).agg(
        visits=("visit", "nunique"), first=("visit", "first")
    )
    rows = pd.DataFrame(
        [("a", 0, 0, 1), ("a", 0, 0, 7), ("a", 9, 0, 3), ("a", 2, 0, 9), ("b", 0, 0, 1)],
        columns=["species", "x", "y", "visit"],
    )
    got = backtest.distances(rows, spots).sort_index()
    # Own visit only, another visit there, two visits there, nearest at 2, nothing else at all.
    assert got.squares.tolist() == [5, 0, 0, 2, np.inf]
