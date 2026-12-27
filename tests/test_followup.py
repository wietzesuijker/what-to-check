import pandas as pd

from what_to_check import followup


def test_only_dutch_records_with_a_status_are_kept_and_no_observer():
    lines = [
        "occurrenceID\trecordedBy\tcountryCode\tscientificName\tidentificationVerificationStatus\n",
        "https://observation.org/observation/7/\tsomeone\tNL\tAa bbb\tApproved | Automated\n",
        'https://observation.org/observation/8\t"one\tBE\tAa bbb\tApproved | Automated\n',
        "https://observation.org/observation/9\tsomeone\tNL\tAa bbb\t\n",
        "https://elsewhere.org/observation/10\tsomeone\tNL\tAa bbb\tApproved | Automated\n",
        "cut off\n",
    ]
    got = list(followup.dutch_records(lines, "2024-09-28"))
    assert got == [("2024-09-28", 7, "Approved | Automated", "Aa bbb")]


def test_records_follow_from_their_first_file_and_approved_species_stand_apart(tmp_path):
    auto, expert = "Approved | Automated", "Approved | Expert | Evidence"
    ids = range(1, 26)
    (tmp_path / "followup").mkdir()
    (tmp_path / "obs").mkdir()
    first = [("2024-10-01", i, auto, "Aa bbbbb") for i in ids]
    first += [("2024-10-01", 90, auto, "Cc ddddd"), ("2024-10-01", 91, expert, "Cc ddddd")]
    later = [("2025-10-01", 90, expert, "Cc ddddd"), ("2025-10-01", 91, auto, "Cc ddddd")]
    for name, rows in (("b", first), ("a", later)):
        table = pd.DataFrame(rows, columns=["day", "id", "status", "name"])
        table.to_parquet(tmp_path / "followup" / f"{name}.parquet")
    # Of the first species one is renamed and one is gone, the rest now has an expert.
    now = [(i, "Aa zzzzz" if i == 1 else "Aa bbbbb", expert) for i in ids if i != 2]
    now += [(90, "Cc ddddd", auto), (91, "Cc ddddd", auto)]
    pd.DataFrame(now, columns=["id", "name", "status"]).assign(modified="2026-03-01").to_parquet(
        tmp_path / "obs" / "occurrence.parquet"
    )
    pd.DataFrame({"id": [*ids, 90, 91], "photo": True}).to_parquet(
        tmp_path / "snapshot2025.parquet"
    )
    pd.DataFrame({"name": ["Aa bbbbb"], "species": ["Aa bbbbb"]}).to_parquet(
        tmp_path / "taxa.parquet"
    )

    result = followup.summarise(followup.follow(tmp_path))
    assert result["all"]["records"] == 26
    assert result["others"] == {"records": 1, "species": 1, "expert": 0, "renamed": 0, "gone": 0}
    approved = result["approved"]["Aa bbbbb"]
    assert (approved["expert"], approved["renamed"], approved["gone"]) == (24, 1, 1)
    assert approved["names"] == [("Aa zzzzz", 1)]
    assert approved["five_days"] == 24
