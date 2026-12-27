import numpy as np
import pandas as pd

from what_to_check import backtest


def test_only_single_changes_of_species_count_as_corrections():
    batch = [("Aa bbbbbb", "Aa cccccc", "renamed")] * backtest.BATCH
    rows = [
        ("Aa bbbbbb", "Aa dddddd", "renamed"),
        ("Aa bbbbbb", "Ee bbbbbb", "renamed"),  # another genus only
        ("Aa bbbbbb", "Aa bbbbbb", "same"),
        *batch,
    ]
    changes = pd.DataFrame(rows, columns=["was", "now", "change"]).assign(id=range(len(rows)))
    assert backtest.single_corrections(changes).tolist() == [True] + [False] * (len(rows) - 1)


def test_a_record_cannot_vouch_for_itself():
    known = pd.DataFrame(
        [("a", 0, 0, 1), ("a", 5, 0, 2), ("a", 9, 0, 3), ("a", 9, 0, 4), ("b", 0, 0, 1)],
        columns=["species", "x", "y", "visit"],
    )
    rows = pd.DataFrame(
        [("a", 0, 0, 1), ("a", 0, 0, 7), ("a", 9, 0, 3), ("a", 2, 0, 9), ("b", 0, 0, 1)],
        columns=["species", "x", "y", "visit"],
    )
    got = backtest.distances(rows, known).sort_index()
    # Own visit only, another visit there, two visits there, nearest at 2, nothing else at all.
    assert got.squares.tolist() == [5, 0, 0, 2, np.inf]
