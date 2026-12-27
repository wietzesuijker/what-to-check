import duckdb
import numpy as np
import pandas as pd

from what_to_check import risk


def test_nearest_expert_uses_neighbouring_squares_and_km():
    cells = pd.DataFrame(
        [("a", 100, 1040, 1), ("a", 101, 1041, 0), ("a", 103, 1040, 0), ("b", 5, 5, 0)],
        columns=["species", "x", "y", "expert"],
    )
    got = risk.nearest_expert(cells).set_index(["species", "x"])
    assert got.loc[("a", 101), "squares"] == 1
    assert got.loc[("a", 103), "squares"] == 3
    assert np.isclose(got.loc[("a", 103), "km"], 3 * 3.41)
    assert np.isinf(got.loc[("b", 5), "km"])
    assert risk.nearest_expert(cells[cells.expert > 0]).empty


def test_candidates_flag_far_and_off_season(tmp_path):
    expert = [("a", 100, 1040, 365, True, False, 0)] * 60
    auto = [
        ("a", 100, 1040, 10, False, True, 1),  # 11 days after 31 December, across the new year
        ("a", 104, 1040, 180, False, True, 2),
        ("a", 104, 1040, 180, False, True, 0),  # no photo, so nothing to check
    ]
    records = pd.DataFrame(
        expert + auto, columns=["species", "x", "y", "day_start", "expert", "automatic", "photos"]
    )
    records = records.assign(
        id=range(len(records)),
        dutch="A",
        group="moths",
        red_list="VU",
        invasive=False,
        shielded=None,
    ).assign(province="Utrecht", year=2024, month=1, day_end=records.day_start)
    cells = pd.DataFrame(
        [("a", 100, 1040, 60), ("a", 104, 1040, 0)], columns=["species", "x", "y", "expert"]
    )
    cells.to_parquet(tmp_path / "cells.parquet")
    db = duckdb.connect()
    db.register("records", records)
    risk.write_candidates(db, tmp_path / "cells.parquet", tmp_path / "out.parquet")
    got = pd.read_parquet(tmp_path / "out.parquet").set_index("id")
    assert got.index.tolist() == [60, 61]
    assert got.gap.tolist() == [False, True]
    assert got.off_season.tolist() == [False, True] and got.far.tolist() == [False, True]
