import numpy as np
import pandas as pd
import pytest

from what_to_check import photo_test
from what_to_check.photo_test import read_sample
from what_to_check.second_look import alter, load, middle, misnamed, orders, report


def photos(rows):
    d = pd.DataFrame(rows, columns=["truth", "given", "sure", "newer", "newer_sure"])
    return d.assign(altered=0.9, squares_away=0, known=100)


def test_the_most_confident_disagreement_comes_first_and_then_doubt():
    d = photos(
        [
            ("a", "a", 0.91, "a", 0.99),
            ("a", "a", 0.99, "a", 0.30),
            ("b", "a", 0.98, "b", 0.50),
            ("b", "a", 0.97, "b", 0.95),
        ]
    )
    d["altered"] = [0.8, 0.9, 0.2, 0.4]
    found = {name: list(order) for name, order in orders(d).items()}
    assert found == {
        "own": [0, 3, 2, 1],
        "altered": [2, 3, 0, 1],
        "placed": [2, 3, 0, 1],
        "counted": [2, 3, 0, 1],
        "newer": [1, 2, 3, 0],
        "second": [3, 2, 1, 0],
    }


def test_doubt_on_altered_copies_is_compared_with_the_models_own_doubt():
    d = photos([("a", "a", 0.95, "a", 0.9)] * 99 + [("b", "a", 0.999, "a", 0.9)])
    d.loc[99, ["altered", "newer_sure"]] = 0.1
    one = report(d)["efforts"][0]
    assert one["altered"]["found"] == 1 and one["own"]["found"] == 0
    assert one["gain"]["altered"] == [1, 1]


def test_a_name_far_from_its_few_records_comes_before_an_equally_doubtful_one():
    d = photos([("a", "a", 0.95, "a", 0.9)] * 4)
    d["squares_away"], d["known"] = [0, 9, 0, 0], [100, 100, 5, 100]
    d["altered"] = [0.9, 0.9, 0.9, 1.0]
    assert list(orders(d)["placed"]) == [1, 2, 0, 3]
    assert list(orders(d)["counted"]) == [2, 0, 1, 3]


def test_place_is_compared_with_the_copies_alone():
    d = photos([("a", "a", 0.95, "a", 0.9)] * 99 + [("b", "a", 0.94, "a", 0.9)])
    d.loc[99, ["squares_away", "known"]] = 9, 3
    d.loc[0, "known"] = 2
    one = report(d)["efforts"][0]
    assert [one[k]["found"] for k in ("own", "altered", "placed", "counted")] == [1, 0, 1, 0]
    assert one["placed"]["few"] == 1 and one["altered"]["few"] == 0
    assert (one["gain"]["placed"], one["gain"]["distance"]) == ([1, 1], [1, 1])


def test_a_species_without_records_counts_as_farthest_away():
    places = pd.DataFrame({"species": ["a", "b"], "x": [0, 90], "y": [0, 0]})
    assert photo_test.away(["a", "b", "c"], [3, 3, 3], [1, 1, 1], places, 40) == [3, 40, 40]


def test_the_copies_score_the_approved_name(tmp_path, monkeypatch):
    names = ["a", "b"]
    chance = {(1, "mirror"): 0.2, (1, "middle"): 0.6, (2, "mirror"): 0.9, (2, "middle"): 0.5}

    def photo(key, change):
        return key, change.__name__

    def chances(images):
        return np.array([[1 - chance[image], chance[image]] for image in images])

    monkeypatch.setattr(photo_test, "namer", lambda root, name: (names, photo, chances))
    older = pd.DataFrame({"key": [1, 3, 2], "s1": ["b", "a", "a"], "p1": [0.95, 0.5, 0.9]})
    older.to_parquet(tmp_path / "older.parquet")
    alter(tmp_path)
    found = pd.read_parquet(tmp_path / "altered.parquet")
    assert list(found.key) == [1, 2]
    assert list(found.altered) == pytest.approx([0.4, 0.3])


def test_the_middle_keeps_three_quarters_of_the_shorter_side():
    class Photo:
        size, width, height = (400, 200), 400, 200

        def crop(self, box):
            return box

    assert middle(Photo()) == (125, 25, 275, 175)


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
    root = tmp_path / "photo_test"
    root.mkdir()
    seen = {"key": [1, 2], "truth": "a", "lon": 5.0, "lat": 52.0, "date": "2026-03-02T10:00"}
    pd.DataFrame(seen).assign(name=["Aus own", "X y"]).to_parquet(root / "sample.parquet")
    pd.DataFrame({"name": ["Aus own"], "species": "c"}).to_parquet(tmp_path / "taxa.parquet")
    pd.DataFrame({"species": ["a", "b", "c"]}).to_parquet(root / "names.parquet")
    for file, name, sure in (("older", "b", 0.95), ("guess", "a", 0.7)):
        d = pd.DataFrame({"key": [1, 2], "s1": [name, "new"], "p1": sure})
        d.to_parquet(root / f"{file}.parquet")
    pd.DataFrame({"key": [1, 2], "altered": 0.6}).to_parquet(root / "altered.parquet")
    places = pd.DataFrame({"species": ["b", "b", "a"], "x": [103, 109, 100], "y": 1041})
    places.assign(n=[4, 3, 9]).to_parquet(root / "places.parquet")
    row, unknown = load(root).itertuples()
    assert (row.truth, unknown.truth) == ("c", "a")
    assert (row.given, row.sure, row.newer, row.newer_sure, row.day) == ("b", 0.95, "a", 0.7, 61)
    assert (row.altered, row.squares_away, row.known) == (0.6, 3, 7)
    assert (unknown.squares_away, unknown.known) == (40, 0)


def test_the_record_s_own_name_is_the_truth_where_the_archive_has_it(tmp_path):
    root = tmp_path / "photo_test"
    root.mkdir()
    pd.DataFrame({"name": ["Aus old"], "species": "Aus new"}).to_parquet(tmp_path / "taxa.parquet")
    pd.DataFrame({"species": ["Aus new", "Bus own"]}).to_parquet(root / "names.parquet")
    names = ["Aus old L.", "Bus own", "Cus none"]
    pd.DataFrame({"name": names, "truth": "drawn"}).to_parquet(root / "sample.parquet")
    assert read_sample(root).truth.tolist() == ["Aus new", "Bus own", "drawn"]
