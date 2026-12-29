import duckdb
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


def test_the_order_weighs_distance_by_known_records_and_leaves_out_near_and_only_records(
    monkeypatch,
):
    monkeypatch.setattr(backtest, "FIRST", (1, 2, 3))
    table = pd.DataFrame(
        [
            (1, np.inf, np.inf, True, 1),
            (2, 5.0, 1, False, 9),
            (3, 60.0, 11, True, 900),
            (4, 90.0, 17, False, 3),
        ],
        columns=["id", "km", "squares", "corrected", "known"],
    )
    # Record 4 is further away, but record 3 is of a much better known species.
    assert backtest.found_first(table) == [[1, 1, 0, 0.5], [2, 1, 1, 1.0]]


def test_company_counts_other_visits_beside_isolated_finds_whatever_became_of_them():
    rows = [
        (1, "a", 0, 0, 1, True),  # Its only neighbour is from the same visit.
        (2, "a", 0, 0, 1, False),
        (3, "a", 20, 20, 2, True),  # Renamed together with its neighbour, still company.
        (4, "a", 21, 21, 3, True),
        (5, "a", 40, 40, 4, False),
        (6, "a", 40, 41, 5, False),
        (7, "a", 60, 60, 6, True),  # Not isolated: a record three squares away.
        (8, "a", 63, 60, 7, False),
        (9, "b", 0, 1, 8, False),
    ]
    past = pd.DataFrame(rows, columns=["id", "species", "x", "y", "visit", "corrected"])
    db = duckdb.connect()
    db.register("past", past)
    result = backtest.company(db, past)
    assert result["corrected"] == 3
    assert result["rules"]["beside"][:2] == [round(2 / 3, 4)] * 2


def test_still_automatic_counts_a_record_once_and_compares_within_its_snapshot():
    columns = ["id", "species", "corrected", "expert", "listed", "far_2", "off_season", "photo"]
    old = pd.DataFrame(
        [
            (1, "a", True, False, True, True, False, False),
            (2, "a", True, True, True, True, False, False),  # An expert approved the new name.
            (3, "a", False, True, True, True, False, False),
            (4, "a", False, False, False, False, False, False),
            (5, "b", True, False, True, True, False, False),  # Nothing to compare with.
        ],
        columns=columns,
    )
    new = pd.DataFrame(
        [
            (1, "a", True, False, True, True, False, False),
            (6, "a", True, False, False, False, False, True),
            (3, "a", False, True, True, True, False, False),
        ],
        columns=columns,
    )
    result = backtest.still_automatic({"old": old, "new": new})
    assert (result["corrected"], result["species"], result["photo"]) == (2, 1, 1)
    # Record 1 against half of the others in the old snapshot, record 6 against all in the new one.
    # One species in two snapshots is resampled as one, so the interval has no width.
    assert result["rules"]["far_2"] == [0.5, 0.75, 0.6667, 0.6667, 0.6667]
