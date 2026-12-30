import json
import re
import zipfile
from pathlib import Path

import pandas as pd
import pytest

from what_to_check import build, risk, status

EXPERT, AUTOMATIC = "Approved | Expert", "Approved | Automated"


def held_back(data: Path, rows: list[tuple]) -> None:
    """The frozen start of the trial: species, x, y and whether the find is held back."""
    frame = pd.DataFrame(rows, columns=["species", "x", "y", "held"])
    frame.astype({"species": str, "x": int, "y": int, "held": bool}).to_parquet(
        data / "trial.parquet"
    )


def example(data: Path, shielded: str | None = None) -> None:
    """Two species: one known near Utrecht only, with automatic records there and far away."""
    rows = [(i, "Aglais io", 5.10, 52.05, 180, EXPERT) for i in range(1, 61)]
    rows += [
        (61, "Aglais io", 5.10, 52.05, 180, AUTOMATIC),
        (62, "Aglais io", 6.50, 53.20, 180, AUTOMATIC),  # far
        (63, "Aglais io", 6.50, 53.20, 20, AUTOMATIC),  # far and out of season
        (64, "Aglais io", 6.50, 53.20, 180, AUTOMATIC),  # far, but without a photo
        (66, "Aglais io", 5.15, 52.05, 180, AUTOMATIC),  # beside a square with an expert
        (65, "Vanessa atalanta", 5.15, 52.05, 180, AUTOMATIC),  # never approved by an expert
    ]
    obs = data / "obs"
    obs.mkdir(parents=True)
    frame = pd.DataFrame(rows, columns=["id", "name", "lon", "lat", "day_start", "status"])
    frame = frame.assign(
        day_end=frame.day_start, year=2024, month=6, family="Nymphalidae", vernacular=None
    ).assign(life_stage=None)
    # The first far record has no province of its own, but its square does.
    frame["province"] = ["Utrecht"] * 61 + [None] + ["Groningen"] * 2 + ["Utrecht", None]
    frame["observer"] = "Private Person"
    frame.to_parquet(obs / "occurrence.parquet")
    with_photo = [61, 62, 63, 66]
    pd.DataFrame({"id": with_photo, "photos": 1, "open_photo": False}).to_parquet(
        obs / "media.parquet"
    )
    taxa = pd.DataFrame({"name": ["Aglais io", "Inachis io", "Vanessa atalanta"]})
    taxa["species"] = ["Aglais io", "Aglais io", "Vanessa atalanta"]
    taxa = taxa.assign(group="butterflies", exotic=False, invasive=False)
    taxa["red_list"] = ["VU", "VU", None]
    taxa["dutch"] = ["Dagpauwoog", "Dagpauwoog", None]
    taxa["shielded"] = [shielded, shielded, None]
    taxa.to_parquet(data / "taxa.parquet")
    db = status.connect(obs, data / "taxa.parquet")
    status.write_cells(db, data / "cells.parquet", 2022)
    risk.write_candidates(db, data / "cells.parquet", data / "candidates.parquet")
    pd.DataFrame({"id": with_photo, "photo": [7, 8, 9, 10], "licence": "by-nc"}).to_parquet(
        data / "photos.parquet"
    )
    pd.DataFrame({"id": [62, 61], "group": "butterflies", "species": "Aglais io"}).assign(
        dutch="Dagpauwoog"
    ).to_parquet(data / "audit.parquet")
    # A name that only GBIF uses for the first species, one square east of the far records.
    pd.DataFrame({"gbif": ["Papilio io"], "species": ["Aglais io"]}).to_parquet(
        data / "names.parquet"
    )
    pd.DataFrame(
        {"species": ["Papilio io"], "dataset": ["m"], "x": [131], "y": [1064], "last_year": [1999]}
    ).to_parquet(data / "elsewhere.parquet")
    pd.DataFrame(
        {"dataset": ["m"], "title": ["Museum"], "doi": ["10.1/a"], "license": ["l"]}
    ).to_parquet(data / "datasets.parquet")
    # Specimens beside the far records of 2024. The latest older one goes on the card.
    pd.DataFrame(
        [("Aglais io", "L.0", 1932, 131, 1063), ("Aglais io", "L.1", 1932, 131, 1063)]
        + [("Aglais io", "L.2", 1905, 130, 1064), ("Aglais io", "L.3", 2024, 130, 1064)],
        columns=["species", "unit", "year", "x", "y"],
    ).to_parquet(data / "specimens.parquet")
    held_back(data, [])
    (data / "lists").mkdir()
    with zipfile.ZipFile(data / "lists/cities500.zip", "w") as z:
        z.writestr("cities500.txt", "")
    (data / "backtest.json").write_text("{}")
    (data / "swaps.json").write_text("{}")
    (data / "abroad.json").write_text("{}")
    (data / "training.json").write_text("{}")
    (data / "caution.json").write_text("{}")
    (data / "revisit.json").write_text("{}")
    (data / "field_season.json").write_text("{}")
    (data / "photo_test.json").write_text("{}")
    (data / "rarity.json").write_text("{}")
    (data / "second_look.json").write_text("{}")
    (data / "followup.json").write_text("{}")


def test_a_failed_build_keeps_the_old_site_data(tmp_path):
    example(tmp_path / "data")
    (tmp_path / "data/rarity.json").unlink()
    old = tmp_path / "site/meta.json"
    old.parent.mkdir()
    old.write_text("old")
    with pytest.raises(FileNotFoundError):
        build.main(tmp_path / "data", tmp_path / "site", "2026-12-22")
    assert old.read_text() == "old"


def test_site_data_from_a_small_archive(tmp_path):
    example(tmp_path / "data")
    out = tmp_path / "site"
    build.main(tmp_path / "data", out, "2026-12-22")
    read = {str(p.relative_to(out)): json.loads(p.read_text()) for p in out.rglob("*.json")}

    meta = read["meta.json"]
    assert meta["totals"] == {"records": 66, "auto": 6, "photos": 4, "auto_photos": 4}
    # Species never approved anywhere count as resting on automatic approval, and as far.
    assert meta["groups"]["butterflies"] == {
        "cells": 4, "lone": 3, "far": 2, "elsewhere": 1, "red": 2, "no_photo": 1,
    }  # fmt: skip
    group = read["g/butterflies.json"]
    assert len(group["season"]) == len(group["species"])
    assert len(group["season"][0]) == 36 and group["season"][1] == ""
    square = {tuple(s[:2]): i for i, s in enumerate(meta["squares"])}
    near = square[103, 1041]
    assert group["lone"] == [
        [0, square[130, 1064], 2, 1, 3, 62], [0, near, 1, 0, 0, 66], [1, near, 0, 1, 1, 0, 2024],
    ]  # fmt: skip
    # All, Red List, nowhere else, both, and the same four for species without a photo.
    assert read["g/all.json"]["by"] == [
        [square[130, 1064], 0, 1, 1, 0, 0, 0, 0, 0, 0], [near, 0, 2, 1, 2, 1, 1, 0, 1, 0],
    ]  # fmt: skip
    # The map of a species tells its expert squares from those nobody reported.
    assert read["e/butterflies.json"] == [[square[102, 1041]], []]
    assert ["Aglais io", "Dagpauwoog", "butterflies"] in read["species.json"]
    assert meta["checks"] == {"unusual": 2, "gap": 3, "held": [0, 0], "specimens": 1}
    assert meta["spread"]["years"] == [[2024, 4, 3, 3, 2]]

    check = read["check.json"]
    assert [r[0] for r in check["records"]] == [62, 63, 66]
    assert check["families"] == ["Nymphalidae"]
    # Far records in a square without an expert, one also out of season, and one near an expert.
    assert [r[6] for r in check["records"]] == [2, 3, 2]
    assert [r[5] > 0 for r in check["records"]] == [True, True, False]
    assert check["records"][0][10:] == [1, 0, 1999] and check["sources"] == [["m", "Museum"]]
    assert check["specimens"] == {f"0,{square[130, 1064]}": ["L.1", 1932]}
    assert read["sources.json"] == [["m", "Museum", "10.1/a", "l"]]
    ((steps, periods),) = read["known.json"]
    assert steps == [square[102, 1041]]
    assert periods[17] == 60 and sum(periods) == 60 and len(periods) == build.PERIODS

    assert [row[0] for row in read["audit/butterflies.json"]] == [62, 61]
    assert "Private Person" not in "".join(p.read_text() for p in out.rglob("*.json"))


def test_shielded_species_are_never_pointed_to(tmp_path):
    for level in ("record", "map"):
        example(tmp_path / level, level)
        out = tmp_path / f"site-{level}"
        build.main(tmp_path / level, out, "2026-12-22")
        assert json.loads((out / "check.json").read_text())["records"] == []
        group = json.loads((out / "g" / "butterflies.json").read_text())
        assert [names[0] for names in group["species"]] == ["Vanessa atalanta"]
        assert json.loads((out / "e" / "butterflies.json").read_text()) == [[]]
        assert group["totals"] == [[group["lone"][0][1], 1, 0]]
        # Only the name is on the site, to tell who looks for it why it is missing.
        assert ["Aglais io", "Dagpauwoog", None] in json.loads((out / "species.json").read_text())
        files = [p for p in out.rglob("*.json") if "Aglais io" in p.read_text()]
        assert {p.name for p in files} <= {"species.json", "butterflies.json", "meta.json"}


def test_listed_species_take_turns_for_a_few_squares():
    rows = pd.DataFrame({"x": [1, 1, 2, 3, 4, 5, 6]}).assign(
        species=["a"] * 5 + ["b", "c"], y=0, red_list=["VU"] * 5 + [None] * 2
    )
    rows = rows.assign(invasive=rows.species == "c", far=rows.x != 2, off_season=False)
    rows["province"] = "Utrecht"
    # Two records in one square count once, and the ordinary record at 2 does not count.
    assert build.turns(rows).tolist() == [0, 0, 4, 1, 2, 4, 0]
    # Out of season comes before far, but does not overtake a threatened species.
    rows.loc[rows.x == 5, "off_season"] = True
    assert build.turns(rows).tolist() == [0, 0, 4, 1, 2, 3, 0]
    # The first square lies at sea.
    rows.loc[rows.x == 1, "province"] = None
    assert build.turns(rows).tolist()[:2] == [5, 5]


def test_a_find_held_back_for_the_trial_is_linked_nowhere(tmp_path):
    data, out = tmp_path / "data", tmp_path / "site"
    example(data)
    # The species is on the Red List by now. The frozen start still holds the find back.
    held_back(data, [("Aglais io", 130, 1064, True), ("Aglais io", 103, 1041, False)])
    build.main(data, out, "2026-12-22")
    assert json.loads((out / "meta.json").read_text())["checks"]["held"] == [1, 2]
    text = (out / "check.json").read_text()
    assert "62" not in text and "63" not in text and "L.1" not in text
    lone = json.loads((out / "g" / "butterflies.json").read_text())["lone"]
    assert [row[5] for row in lone if row[4] & 1] == [0, 0]


def test_page_texts_exist_in_both_languages():
    site = Path(__file__).parents[1] / "site"
    texts = (site / "i18n.js").read_text()
    dutch, english = texts.split("const en = {")
    keys = [set(re.findall(r"(?:^  |, )(\w+): ", part, re.M)) for part in (dutch, english)]
    used = set(
        re.findall(
            r"data-t(?:-(?:label|placeholder))?=\"(\w+)\"", (site / "index.html").read_text()
        )
    )
    for script in site.glob("*.js"):
        used |= set(re.findall(r"\bt\('(\w+)'", script.read_text()))
    assert not used - keys[0] and not used - keys[1]
