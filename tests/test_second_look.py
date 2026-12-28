import pandas as pd
import pytest

from what_to_check.second_look import load, misnamed, orders, report


def photos(rows):
    return pd.DataFrame(rows, columns=["truth", "given", "sure", "newer", "newer_sure"])


def test_the_most_confident_disagreement_comes_first_and_then_doubt():
    d = photos(
        [
            ("a", "a", 0.91, "a", 0.99),
            ("a", "a", 0.99, "a", 0.30),
            ("b", "a", 0.98, "b", 0.50),
            ("b", "a", 0.97, "b", 0.95),
        ]
    )
    found = {name: list(order) for name, order in orders(d).items()}
    assert found == {"own": [0, 3, 2, 1], "newer": [1, 2, 3, 0], "second": [3, 2, 1, 0]}


def test_only_approved_names_count_and_shared_mistakes_stay_hidden():
    right = [("a", "a", 0.95 + i / 10_000, "a", 0.9) for i in range(95)]
    d = photos(
        [
            *right,
            ("a", "a", 0.95, "a", 0.9),
            ("a", "a", 0.95, "a", 0.9),
            ("b", "a", 0.999, "b", 0.9),
            ("c", "a", 0.999, "a", 0.99),
            ("e", "a", 0.999, "a", 0.99),
            ("d", "a", 0.89, "d", 0.9),
        ]
    )
    result = report(d)
    counts = {k: result[k] for k in ("photos", "approved", "wrong", "species", "shared", "differ")}
    assert list(counts.values()) == [101, 100, 3, 3, 2, 1]
    one, five = result["efforts"]
    assert (one["checked"], five["checked"]) == (1, 5)
    assert one["second"]["found"] == 1 and one["own"]["found"] == 0
    assert one["second"]["share"][0] == pytest.approx(1 / 3)
    assert one["gain"]["own"][1] > 0.5 and one["gain"]["own"][0] >= 0
    assert five["second"]["found"] == 1


def test_a_species_is_misnamed_from_three_photos_and_half_of_them_wrong():
    d = photos(
        [
            *[("a", "x", 0.9, "x", 0.9)] * 2,
            *[("a", "a", 0.9, "a", 0.9)] * 2,
            *[("b", "x", 0.9, "x", 0.9)] * 2,
            ("c", "x", 0.9, "x", 0.9),
            *[("c", "c", 0.9, "c", 0.9)] * 2,
        ]
    )
    assert list(misnamed(d)) == [True] * 4 + [False] * 5


def test_the_older_model_gives_the_approved_name(tmp_path):
    seen = {"key": [1], "truth": ["a"], "lon": [5.0], "lat": [52.0], "date": ["2026-03-02T10:00"]}
    pd.DataFrame(seen).to_parquet(tmp_path / "sample.parquet")
    for file, name, sure in (("older", "b", 0.95), ("guess", "a", 0.7)):
        d = pd.DataFrame({"key": [1], "s1": [name], "p1": [sure]})
        d.to_parquet(tmp_path / f"{file}.parquet")
    row = load(tmp_path).iloc[0]
    assert (row.given, row.sure, row.newer, row.newer_sure, row.day) == ("b", 0.95, "a", 0.7, 61)
