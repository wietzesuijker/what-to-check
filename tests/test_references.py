import duckdb
import pandas as pd

from what_to_check import references


def test_select_and_encode_prefers_open_expert_stage_and_quarter_and_excludes_shielded():
    db = duckdb.connect()
    records = pd.DataFrame(
        [
            # (id, species, life_stage, day_start, day_end, year, expert, shielded)
            (1, "Aglais io", "imago", 120, 120, 2024, True, None),
            (2, "Aglais io", "imago", 125, 125, 2025, True, None),  # newer Q2 imago
            (3, "Aglais io", "caterpillar", 170, 170, 2025, True, None),  # Q2 caterpillar
            (4, "Aglais io", "imago", 210, 210, 2025, True, None),  # Q3 imago
            (5, "Aglais io", "imago", 130, 130, 2026, False, None),  # automatic: must skip
            (6, "Aglais io", "imago", 131, 131, 2026, True, None),  # closed (-nd): must skip
            (7, "Orchis militaris", "flowering", 140, 140, 2025, True, "map"),  # shielded: skip
        ],
        columns=[
            "id",
            "species",
            "life_stage",
            "day_start",
            "day_end",
            "year",
            "expert",
            "shielded",
        ],
    )
    media = pd.DataFrame(
        [
            (1, 1, True),
            (2, 1, True),
            (3, 1, True),
            (4, 1, True),
            (5, 1, True),
            (6, 1, False),
            (7, 1, True),
        ],
        columns=["id", "photos", "open_photo"],
    )
    db.register("records", records)
    db.register("media", media)

    listed = pd.DataFrame({"species": ["Aglais io", "Orchis militaris"]})
    selected = references.select_reference_records(db, listed)
    assert set(selected.species) == {"Aglais io"}
    assert 5 not in set(selected.id)
    assert 6 not in set(selected.id)

    photos = pd.DataFrame(
        [
            (2, 200, "by-nc-nd"),  # ND photo on same record must be skipped
            (2, 201, "by"),
            (3, 301, "zero"),
            (4, 401, "by-nc"),
        ],
        columns=["id", "photo", "licence"],
    )
    attached = references.attach_photos(selected, photos)
    payload = references.build_references_json(attached, ["Aglais io"], ["caterpillar", "imago"])
    assert payload["licences"] == ["by", "by-nc", "zero"]
    # Exact (species=0, stage=imago(1), quarter=1) picks newer record 2 with open photo 201 (by=0)
    assert payload["by"]["0,1,1"] == [2, 201, 0, 2025, 125, 1]
    # Exact (species=0, stage=caterpillar(0), quarter=1) picks record 3 with photo 301 (zero=2)
    assert payload["by"]["0,0,1"] == [3, 301, 2, 2025, 170, 0]
    # Exact (species=0, stage=imago(1), quarter=2) picks record 4
    assert payload["by"]["0,1,2"] == [4, 401, 1, 2025, 210, 1]
    # Species-level fallback exists
    assert "0" in payload["by"]

    # Pruning keeps only the winning fallback keys queried by check.json records.
    pruned = references.build_references_json(
        attached, ["Aglais io"], ["caterpillar", "imago"], needed=[(0, 1, 120), (0, -1, 10)]
    )
    assert set(pruned["by"]) == {"0,1,1", "0"}


def test_build_writes_references_json_and_excludes_shielded(tmp_path):
    import json

    from test_build import example

    from what_to_check import build

    data, out = tmp_path / "data", tmp_path / "site"
    example(data)
    pd.DataFrame(
        [
            ("Aglais io", "", 1, 1, 500, "by", 2024, 180, ""),
            ("Aglais io", "", -1, 1, 500, "by", 2024, 180, ""),
            ("Orchis militaris", "", -1, 9, 900, "by", 2024, 180, ""),
        ],
        columns=[
            "species",
            "stage",
            "quarter",
            "id",
            "photo",
            "licence",
            "year",
            "day",
            "ref_stage",
        ],
    ).to_parquet(data / "references.parquet", index=False)
    build.main(data, out, "2026-12-22")
    refs = json.loads((out / "references.json").read_text())
    assert refs["licences"] == ["by"]
    # Records 62 & 66 are day 180 (quarter 1); record 63 is day 20 (quarter 0 -> falls back to "0")
    assert set(refs["by"]) == {"0,,1", "0"}
    assert "Orchis militaris" not in (out / "references.json").read_text()
