import duckdb
import pandas as pd

from what_to_check import swaps


def test_a_swapped_record_is_caught_by_place_or_by_season_only():
    pairs = pd.DataFrame(
        [("a", "b", 3), ("c", "b", 1), ("a", "unknown", 5)], columns=["was", "became", "n"]
    )
    # Near and in season across the year's end, far, near but in summer.
    others = pd.DataFrame(
        [("b", 1, 1, 360), ("b", 2, 0, 5), ("b", 0, 0, 180)], columns=["species", "x", "y", "day"]
    )
    squares = pd.DataFrame([("a", 0, 0), ("c", 0, 0)], columns=["species", "x", "y"])
    # Species c has too few dated records for a season.
    days = pd.DataFrame([("a", 5, 50), ("c", 5, 49)], columns=["species", "day", "n"])
    got = swaps.caught(pairs, others, squares, days)
    assert got.became.tolist() == ["b", "b"]
    assert got.caught.round(4).tolist() == [0.6667, 0.3333]


def test_pairs_weigh_by_their_renames():
    pairs = pd.DataFrame([("a", 3, 1.0), ("b", 1, 0.0)], columns=["was", "n", "caught"])
    result = swaps.summarise(pairs, pd.Series([True, False]))
    assert result == {"caught": [0.75, 0.0, 1.0], "species": 2, "renames": 2, "seen": 1}


def test_the_report_splits_species_by_their_share_of_automatic_approvals():
    table = pd.DataFrame(
        [("a", 1, 0.0), ("b", 1, 0.5), ("c", 2, 1.0), ("e", 1, 0.0)],
        columns=["was", "n", "caught"],
    )
    renamed = [("a", False), ("b", True), ("c", True), ("e", False), ("shielded", True)]
    tested = pd.DataFrame(
        [(species, False, listed) for species, _ in renamed for listed in (True, False)]
        + [(species, True, listed) for species, listed in renamed],
        columns=["species", "corrected", "listed"],
    )
    automatic = pd.Series([0.6, 0.3, 0.0, 0.9, 0.9], index=["a", "b", "c", "e", "shielded"])
    listed = pd.DataFrame(
        [("a", True, 2), ("a", True, 4), ("c", False, 0), ("d", True, 2)],
        columns=["species", "far", "squares"],
    )
    got = swaps.report(table, tested, automatic, listed)
    assert [got["all"][k] for k in ("renames", "seen")] == [4, 2]
    assert [got["mostly"][k] for k in ("renames", "seen")] == [2, 0]
    bands = [(b["to"], b["renames"], b["seen"], b["list"]) for b in got["bands"]]
    assert bands == [(0.1, 1, 1, 0.25), (0.5, 1, 1, 0), (0.7, 1, 0, 0.5), (1, 1, 0, 0)]
    assert [band["ratio"][2] for band in got["bands"]] == [2, 2, 0, 0]
    assert got["nearest"] == 0.6667


def test_only_records_with_a_photo_count_for_the_share():
    db = duckdb.connect()
    db.execute("""
        CREATE TABLE records AS SELECT * FROM (VALUES
          ('a', true, false, 1), ('a', true, false, 2), ('a', false, true, 1),
          ('a', false, true, 0), ('a', false, true, 0), ('a', false, true, 0),
          ('b', false, true, 1), ('b', true, false, 0), ('b', false, false, 1),
          ('a', false, false, 1)
        ) AS t(species, automatic, expert, photos)
    """)
    assert swaps.shares(db).round(4).to_dict() == {"a": 0.6667, "b": 0.0}
