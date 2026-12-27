import duckdb
import pandas as pd

from what_to_check import spread


def test_only_approval_in_the_first_year_confirms_a_new_square(monkeypatch):
    monkeypatch.setattr(spread, "MIN_NEW", 1)
    rows = [
        ("a", 1, 2017, True, 1),
        ("a", 2, 2017, False, 1),
        ("a", 2, 2020, True, 1),  # an expert came later
        ("a", 3, 2025, False, 0),
        ("a", 4, 2025, False, 1),
        ("a", 4, 2025, True, 1),
        ("b", 1, 2026, False, 1),  # after the last full year
    ]
    records = pd.DataFrame(rows, columns=["species", "x", "year", "expert", "photos"])
    records = records.assign(y=0, group="moths", dutch=None)
    db = duckdb.connect()
    db.register("records", records)
    got = spread.new_squares(db, 2025)
    assert got["years"] == [(2017, 2, 1, 2, 1), (2025, 2, 1, 1, 0)]
    assert got["groups"] == [("moths", 2017, 2, 1), ("moths", 2025, 2, 1)]
    assert got["species"] == [("a", None, "moths", 2, 1)]
