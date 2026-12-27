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


def test_the_order_starts_far_away_and_leaves_out_only_records(monkeypatch):
    monkeypatch.setattr(backtest, "FIRST", (1, 2, 9))
    table = pd.DataFrame(
        [(1, np.inf, True), (2, 5.0, False), (3, 90.0, True), (4, 7.0, False)],
        columns=["id", "km", "corrected"],
    )
    assert backtest.farthest_first(table, 100, 10) == [[1, 1, 0.1], [2, 1, 0.2]]
