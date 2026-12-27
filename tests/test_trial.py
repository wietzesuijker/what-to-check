from hashlib import sha256

import pandas as pd
import pytest

from what_to_check import trial


def candidates(n=2000):
    rows = [(i, f"Aa b{i // 2}", 100, 1000, None, False) for i in range(n)]
    rows += [(n, "Red one", 1, 1, "VU", False), (n + 1, "New one", 1, 1, None, True)]
    table = pd.DataFrame(rows, columns=["id", "species", "x", "y", "red_list", "invasive"])
    return table.assign(far=True, off_season=False)


def draw(tmp_path, table):
    tmp_path.mkdir(exist_ok=True)
    table.to_parquet(tmp_path / "candidates.parquet")
    pd.DataFrame({"id": [0]}).to_parquet(tmp_path / "audit.parquet")
    trial.start(tmp_path)
    return pd.read_parquet(tmp_path / "trial.parquet")


def test_one_in_five_ordinary_finds_is_held_back_and_the_start_is_kept(tmp_path):
    candidates().to_parquet(tmp_path / "candidates.parquet")
    pd.DataFrame({"id": [0]}).to_parquet(tmp_path / "audit.parquet")
    counts = trial.start(tmp_path)
    # The Red List find, the invasive one and the one in the sample take no part.
    assert sum(counts.values()) == 999
    assert 160 < counts[True] < 240
    with pytest.raises(FileExistsError):
        trial.start(tmp_path)


def test_the_draw_follows_from_species_and_square_alone(tmp_path):
    table = candidates(400).assign(species="Aa bb", red_list=None, invasive=False)
    table["x"] = table.id
    found = draw(tmp_path / "one", table)
    rule = [
        int(sha256(f"Aa bb|{x}|{y}".encode()).hexdigest()[:8], 16) % 5 == 0
        for x, y in zip(found.x, found.y, strict=True)
    ]
    assert found.held.tolist() == rule and 0 < sum(rule) < len(rule)
    # Another record in a square changes nothing in the draw.
    more = pd.concat([table, table[table.id > 0].assign(id=table.id + 1000)])
    assert draw(tmp_path / "two", more).held.tolist() == rule


def test_result_counts_finds_and_not_records(tmp_path):
    finds = [("Aa", [1, 2], False), ("Bb", [3], False), ("Cc", [4, 5], True), ("Dd", [6], True)]
    start = pd.DataFrame(finds, columns=["species", "ids", "held"]).assign(x=1, y=1)
    start.to_parquet(tmp_path / "trial.parquet")
    now = {1: "Approved | Automated", 2: "Approved | Expert | Evidence", 3: "Approved | Automated"}
    now |= {4: "Approved | Automated", 6: "Approved | Automated"}
    later = tmp_path / "later.parquet"
    pd.DataFrame({"id": now.keys(), "status": now.values()}).to_parquet(later)
    found = trial.result(tmp_path / "trial.parquet", later)
    assert found["approved"]["shown"] == [1, 2] and found["approved"]["held"] == [0, 2]
    # Record 5 is gone, so its find counts as settled.
    assert found["settled"]["shown"] == [1, 2] and found["settled"]["held"] == [1, 2]
    assert not found["helps"]


@pytest.mark.parametrize(("approved", "helps"), [(2, False), (30, True)])
def test_the_list_helps_only_if_the_whole_interval_is_above_zero(tmp_path, approved, helps):
    ids = range(200)
    start = pd.DataFrame({"species": [f"Aa {i}" for i in ids], "ids": [[i] for i in ids]})
    start.assign(held=[i >= 100 for i in ids], x=1, y=1).to_parquet(tmp_path / "trial.parquet")
    status = ["Approved | Expert" if i < approved else "Approved | Automated" for i in ids]
    later = tmp_path / "later.parquet"
    pd.DataFrame({"id": ids, "status": status}).to_parquet(later)
    assert trial.result(tmp_path / "trial.parquet", later)["helps"] is helps


def test_result_refuses_an_archive_with_other_statuses(tmp_path):
    draw(tmp_path, candidates(200))
    later = tmp_path / "later.parquet"
    pd.DataFrame({"id": [0], "status": ["Goedgekeurd | Expert"]}).to_parquet(later)
    trial.result(tmp_path / "trial.parquet", later)  # a record outside the trial
    pd.DataFrame({"id": [2], "status": ["Goedgekeurd | Expert"]}).to_parquet(later)
    with pytest.raises(ValueError, match="Goedgekeurd"):
        trial.result(tmp_path / "trial.parquet", later)


def test_interval_of_a_difference():
    # Newcombe 1998, method 10, first example: 56/70 against 48/80.
    low, high = trial.difference((56, 70), (48, 80))["difference"][1:]
    assert (round(low, 4), round(high, 4)) == (0.0524, 0.3339)
