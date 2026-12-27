import duckdb
import numpy as np
import pytest

from what_to_check.caution import counts, summarise


def test_far_finds_are_set_against_ordinary_finds_of_the_same_species():
    db = duckdb.connect()
    # Known at 0,0. In 2025 ten photo finds lie three squares away and two lie four away, one of
    # them after another in the same year. One more has no photo. The other species stay out: one
    # is vulnerable, one has too few earlier approvals by an expert.
    db.execute("""
        CREATE TABLE records AS
        SELECT 'a' AS species, 'p' AS observer, 0 AS x, 0 AS y, 2020 AS year, 1 AS photos,
          true AS expert, false AS automatic, NULL AS shielded FROM range(50)
        UNION ALL SELECT 'a', 'p', 3, 0, 2025, 1, i >= 5, i < 5, NULL FROM range(10) t(i)
        UNION ALL SELECT 'a', 'q', 4, 0, 2025, 1, i > 0, i = 0, NULL FROM range(2) t(i)
        UNION ALL SELECT 'a', 'q', 4, 0, 2025, 0, false, true, NULL
        UNION ALL SELECT 'rare', 'p', 0, 0, 2020, 1, i < 49, i >= 49, NULL FROM range(60) t(i)
        UNION ALL SELECT 'rare', 'p', x % 5, 0, 2025, 1, true, false, NULL FROM range(50) t(x)
        UNION ALL SELECT 'shy', 'p', 0, 0, 2020, 1, true, false, 'x' FROM range(50)
        UNION ALL SELECT 'shy', 'p', x % 5, 0, 2025, 1, true, false, 'x' FROM range(50) t(x)
    """)
    assert counts(db, 2025).tolist() == [[0, 0, 0, 0, 10, 5], [0, 1, 2, 1, 0, 0]]
    assert counts(db, 2024).shape == (0, 6)


def test_ratio_uses_each_species_own_rate():
    # Pooled, far finds look twice as automatic. Within species there is no difference.
    rows = np.array([[0, 0, 90, 81, 10, 9], [1, 0, 10, 1, 90, 9]])
    result = summarise(rows)
    assert result["ratio"] == pytest.approx([1, 1, 1])
    assert result["automatic"] == 82
    assert summarise(np.empty((0, 6))) is None


def test_one_observer_with_all_automatic_far_finds_widens_the_interval():
    even = np.array([[s, o, 2, 1, 10, 5] for s in range(30) for o in range(10)])
    lone = even.copy()
    lone[:, 3] = np.where(lone[:, 1] == 0, 2, 0)
    low, high = summarise(even)["ratio"][1:]
    wide_low, wide_high = summarise(lone)["ratio"][1:]
    assert wide_high - wide_low > high - low + 0.3


def test_one_species_with_all_automatic_far_finds_widens_the_interval():
    even = np.array([[s, s * 10 + o, 2, 1, 10, 5] for s in range(30) for o in range(10)])
    lone = even.copy()
    lone[:, 3] = np.where(lone[:, 0] < 2, 2, 0)
    low, high = summarise(even)["ratio"][1:]
    wide_low, wide_high = summarise(lone)["ratio"][1:]
    assert wide_high - wide_low > high - low + 0.2
