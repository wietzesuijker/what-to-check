import numpy as np
import pandas as pd
import pytest

from what_to_check import photo_test


def test_the_rules_look_at_the_suggested_species():
    places = pd.DataFrame({"species": ["a", "b"], "x": [10, 50], "y": [10, 50]})
    days = pd.DataFrame({"species": ["a", "b"], "day": [360, 360], "n": [60, 49]})
    d = pd.DataFrame(
        [("a", 11, 1), ("a", 12, 1), ("a", 10, 100), ("b", 50, 100), ("c", 10, 1)],
        columns=["s1", "x", "day"],
    )
    d["y"] = [10, 10, 10, 50, 10]
    # Near, two squares away, out of season, season unknown, never approved by an expert.
    assert photo_test.flags(d, places, days).tolist() == [False, True, True, False, True]


def suggestions(rows: list[tuple]) -> pd.DataFrame:
    """Rows of species, confidence, flagged, number wrong and number of photos."""
    return pd.DataFrame(
        [(s, p, flag, i < wrong) for s, p, flag, wrong, n in rows for i in range(n)],
        columns=["s1", "p1", "flag", "wrong"],
    )


def test_equal_confidence_removes_a_difference_that_confidence_explains():
    rows = [("a", 0.1, True, 45, 90), ("a", 0.1, False, 5, 10)]
    rows += [("a", 0.9, True, 1, 10), ("a", 0.9, False, 9, 90)]
    d = suggestions(rows)
    stratum = (d.p1 > 0.5).to_numpy().astype(int)
    assert photo_test.equal(d, stratum)[0] == pytest.approx(1)
    assert photo_test.equal(d, np.zeros(len(d), int))[0] == pytest.approx(0.46 / 0.14)


def test_the_least_confident_get_as_many_checks_as_the_rule():
    found = photo_test.checks(
        suggestions(
            [("a", 0.99, True, 3, 10), ("a", 0.91, False, 1, 10), ("a", 0.95, False, 0, 80)]
        )
    )
    assert (found["flagged"], found["wrong"], found["both"]) == (10, 4, 0)
    assert found["if_flagged"][0] == pytest.approx(0.3)
    assert found["otherwise"][0] == pytest.approx(1 / 90)
    assert found["rule_finds"][0] == pytest.approx(0.75)
    assert found["doubt_finds"][0] == pytest.approx(0.25)


def test_every_suggestion_falls_in_one_step_of_confidence(monkeypatch):
    monkeypatch.setattr(photo_test, "STEPS", (0, 0.9))
    found = photo_test.steps(
        suggestions(
            [("a", 0.1, True, 3, 4), ("a", 0.89, False, 1, 4)]
            + [("a", 0.9, True, 1, 2), ("a", 1.0, False, 0, 5)]
        )
    )
    assert [(row["flagged"], row["others"]) for row in found] == [(4, 4), (2, 5)]
    assert [row["if_flagged"][0] for row in found] == [0.75, 0.5]
    assert [row["otherwise"][0] for row in found] == [0.25, 0]


def test_a_sure_suggestion_far_from_home_moves_up_in_the_combined_order(monkeypatch):
    monkeypatch.setattr(photo_test, "EFFORTS", (0.1,))
    d = pd.DataFrame({"s1": "a", "p1": [0.95, 0.9] + [0.99] * 8, "wrong": [True] + [False] * 9})
    d["squares_away"] = [60] + [0] * 9
    found = photo_test.effort(d)["0.1"]
    assert (found["confidence"][0], found["combined"][0], found["difference"][0]) == (0, 1, 1)


def test_confidence_alone_needs_more_photos_to_find_as_many_mistakes():
    d = pd.DataFrame({"p1": [0.5, 0.6, 0.7, 0.8], "wrong": [True, False, True, False]})
    assert photo_test.matching(d, 0.5) == 0.25
    assert photo_test.matching(d, 1.0) == 0.75


def test_a_photo_of_the_same_species_place_and_day_is_repeated():
    first = pd.DataFrame({"truth": ["a"], "day": [80], "lon": [5.0], "lat": [52.0]})
    d = pd.concat([first, first.assign(truth="b"), first.assign(day=81), first.assign(lat=52.1)])
    assert photo_test.repeated(d, first).tolist() == [True, False, False, False]
