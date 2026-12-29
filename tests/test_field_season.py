import duckdb
import numpy as np
import pytest

from what_to_check import field_season


def test_window_shares_wrap_across_year_boundary():
    counts = np.zeros((1, field_season.PERIODS))
    counts[0, 35] = 50
    counts[0, 0] = 50
    shares = field_season.window_shares(counts)[0]
    assert shares[0] == pytest.approx(1.0)
    assert shares[35] == pytest.approx(1.0)
    assert shares[1] == pytest.approx(0.5)
    assert shares[34] == pytest.approx(0.5)
    assert shares[18] == pytest.approx(0.0)


def test_encode_season_drops_sparse_and_encodes_base36():
    sparse = np.zeros(field_season.PERIODS)
    sparse[10] = 9
    assert field_season.encode_season(sparse) == ""

    counts = np.zeros(field_season.PERIODS)
    counts[17] = 100
    encoded = field_season.encode_season(counts)
    assert len(encoded) == field_season.PERIODS
    # Peak bins saturate at 'z' (35%+), off-season bins are '0'.
    assert encoded[16] == "z" and encoded[17] == "z" and encoded[18] == "z"
    assert encoded[0] == "0"


def test_middle_rank_gives_ties_no_advantage():
    values = np.array([5, 1, 1, 1, 0])
    assert [field_season.middle_rank(values, i) for i in range(5)] == [1, 3, 3, 3, 5]


def test_evaluate_year_uses_only_prior_years_and_ranks_seasonal_hit_first():
    db = duckdb.connect()
    rows = []
    # 12 candidate photo-less species in square (10, 10) before 2025:
    # 'winter_sp' is on the Red List, which must not help the date-free order, and has 40 dated
    # records in late December (day 355);
    # 11 'summer_k' species have photo records in July (day 195), so an order by photo records
    # in the country puts all 11 ahead of 'winter_sp'.
    for i in range(40):
        rows.append(("winter_sp", 20 + i % 5, 10, 2022, 355, 355, 0, True, False, None, None))
    rows.append(("winter_sp", 10, 10, 2023, 355, 355, 0, False, True, "VU", None))
    for k in range(11):
        sp = f"summer_{k}"
        for i in range(40):
            rows.append((sp, 20 + i % 5, 10, 2022, 195, 195, 1, True, False, None, None))
        rows.append((sp, 10, 10, 2024, 195, 195, 0, False, True, None, None))
    # In 2025, 'winter_sp' gets a first photo on Dec 22 (day 356) -> expert approved!
    rows.append(("winter_sp", 10, 10, 2025, 356, 356, 1, True, False, None, None))
    # Shielded species must be ignored.
    rows.append(("shielded_sp", 10, 10, 2023, 355, 355, 0, False, True, "VU", "map"))
    rows.append(("shielded_sp", 10, 10, 2025, 356, 356, 1, True, False, "VU", "map"))

    db.execute("""
        CREATE TABLE records (
            id INT, species TEXT, x INT, y INT, year INT, day_start INT, day_end INT,
            photos INT, expert BOOL, automatic BOOL, red_list TEXT, shielded TEXT,
            invasive BOOL, observer TEXT
        )
    """)
    db.executemany(
        "INSERT INTO records VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, false, 'obs1')",
        [(idx + 1, *r) for idx, r in enumerate(rows)],
    )
    res = field_season.evaluate_year(db, 2025)
    assert res["hits"] == 1
    # Date-aware puts winter_sp #1 (in top 5 & top 10); the date-free order puts all 11
    # summer species ahead of it (rank 12, outside top 10).
    assert res["top5"][0] == 1.0 and res["top5"][1] == 0.0
    assert res["top10"][0] == 1.0 and res["top10"][1] == 0.0
    assert "winter" in res["quarters"] and len(res["quarters"]["winter"]) == 6


def test_coverage_excludes_shielded_species_and_sea_squares(tmp_path):
    db = duckdb.connect()
    db.execute("""
        CREATE TABLE records (
            species TEXT, x INT, y INT, day_start INT, day_end INT,
            expert BOOL, province TEXT
        )
    """)
    for _ in range(25):
        db.execute("INSERT INTO records VALUES ('open_sp', 10, 10, 356, 356, true, 'Utrecht')")
        db.execute("INSERT INTO records VALUES ('shield_sp', 11, 10, 356, 356, true, 'Utrecht')")
        db.execute("INSERT INTO records VALUES ('sea_sp', 5, 5, 356, 356, true, NULL)")
    cells_path = tmp_path / "cells.parquet"
    taxa_path = tmp_path / "taxa.parquet"
    db.execute(f"""
        COPY (SELECT * FROM (VALUES
          ('open_sp', 10, 10, 0, 0), ('shield_sp', 11, 10, 0, 0), ('sea_sp', 5, 5, 0, 0)
        ) t(species, x, y, expert, auto_photo)) TO '{cells_path}' (FORMAT PARQUET)
    """)
    db.execute(f"""
        COPY (SELECT * FROM (VALUES
          ('open_sp', NULL), ('shield_sp', 'map'), ('sea_sp', NULL)
        ) t(species, shielded)) TO '{taxa_path}' (FORMAT PARQUET)
    """)
    cov = field_season.coverage(db, cells_path, taxa_path)
    # Only open_sp + sea_sp are unshielded (2 cells); only land squares (10,10) and (11,10) count.
    assert cov["cells"] == 2
    assert cov["squares"] == 2
    assert cov["seasons"]["winter"]["own"] == pytest.approx(0.5)
    assert cov["seasons"]["winter"]["near"] == pytest.approx(1.0)
    assert cov["seasons"]["winter"]["median"] == pytest.approx(1.0)
