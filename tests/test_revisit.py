import duckdb
import pandas as pd
import pytest

from what_to_check import revisit


def test_only_places_without_a_photo_or_an_expert_before_count():
    db = duckdb.connect()
    # Before 2025: a rests on an automatic record without photo at 0 to 3, b had a photo,
    # c an expert, d a vulnerable species. In 2025 all get a photo that an expert approved, but
    # a gets no photo at 1, an automatic photo at 2 and an expert on a plain record at 3.
    db.execute("""
        CREATE TABLE records AS SELECT row_number() OVER () AS id, * FROM (VALUES
          ('a', 0, 2020, 0, false, true, NULL), ('a', 1, 2020, 0, false, true, NULL),
          ('a', 2, 2020, 0, false, true, NULL), ('a', 3, 2020, 0, false, true, NULL),
          ('b', 0, 2020, 1, false, true, NULL), ('c', 0, 2020, 0, true, false, NULL),
          ('d', 0, 2020, 0, false, true, 'map'),
          ('a', 0, 2025, 1, true, false, NULL), ('a', 1, 2025, 0, false, true, NULL),
          ('a', 2, 2025, 1, false, true, NULL), ('a', 3, 2025, 1, false, true, NULL),
          ('a', 3, 2025, 0, true, false, NULL), ('b', 0, 2025, 1, true, false, NULL),
          ('c', 0, 2025, 1, true, false, NULL), ('d', 0, 2025, 1, true, false, 'map'),
          ('a', 9, 2025, 1, true, false, NULL)
        ) t(species, x, year, photos, expert, automatic, shielded)
    """)
    db.execute("""ALTER TABLE records ADD y INT DEFAULT 0;
        ALTER TABLE records ADD "group" TEXT DEFAULT 'moths';
        ALTER TABLE records ADD red_list TEXT; ALTER TABLE records ADD invasive BOOL;
        ALTER TABLE records ADD observer TEXT DEFAULT 'p'""")
    found = revisit.places(db, 2025)
    assert set(found.species) == {"a"} and not found.listed.any()
    seen = sorted(zip(found.photo, found.reviewed, found.photo_reviewed, strict=True))
    assert seen == [
        (False, False, False),
        (True, False, False),
        (True, True, False),
        (True, True, True),
    ]


def frame(rows: list[tuple]) -> pd.DataFrame:
    found = pd.DataFrame(rows, columns=["species", "observer", "photo", "reviewed"])
    return found.assign(group="moths", listed=False, photo_reviewed=found.reviewed & found.photo)


def test_the_same_species_are_compared():
    # Pooled, a photo looks good only because the well-reviewed species a gets the photos.
    rows = [("a", "p", True, True)] * 90 + [("a", "p", False, True)] * 10
    rows += [("b", "p", True, False)] * 10 + [("b", "p", False, False)] * 90
    result = revisit.summarise(frame(rows))
    assert result["photo"][:2] == [100, pytest.approx(0.9)]
    assert result["plain"] == [100, pytest.approx(0.1)]
    assert result["same"] == [2, pytest.approx(0.9), pytest.approx(0.9)]
    assert result["groups"]["moths"][:2] == [100, pytest.approx(0.9)]
    assert result["listed"] == [0, 0.0, 0.0, 0.0]
    assert revisit.summarise(frame(rows[:50]))["groups"] == {}


def test_one_observer_with_all_approvals_widens_the_interval():
    even = frame([(s, o, True, (s + o) % 2 == 0) for s in range(30) for o in range(10)])
    lone = even.assign(reviewed=even.observer < 5)
    low, high = revisit.share(even)[2:]
    wide_low, wide_high = revisit.share(lone)[2:]
    assert wide_high - wide_low > high - low + 0.3
