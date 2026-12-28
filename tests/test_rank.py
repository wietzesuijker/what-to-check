import json
from pathlib import Path

import pandas as pd
import pytest

from what_to_check.rank import rank
from what_to_check.second_look import publishable, summary

ROOT = Path(__file__).parent.parent


def write(folder, text):
    (folder / "names.csv").write_text(text)
    return folder / "names.csv"


def test_disagreements_come_first_and_other_columns_stay(tmp_path):
    rows = "id,name,newer,newer_sure\n007,a,a,0.9\n2,a,a,0.3\n3,a,b,0.5\n4,a, a ,0.6\n5,a,b,0.8\n"
    found = rank(write(tmp_path, rows))
    assert list(found.id) == ["5", "3", "2", "4", "007"]
    assert list(found.columns) == ["id", "name", "newer", "newer_sure"]


def test_a_table_without_photos_stays_empty(tmp_path):
    assert rank(write(tmp_path, "name,newer,newer_sure\n")).empty


@pytest.mark.parametrize(
    ("text", "message"),
    [
        ("", "empty"),
        ("name,sure\na,1\n", "newer, newer_sure"),
        ("name;newer;newer_sure\na;b;0.5\n", "commas"),
        ("name,newer,newer_sure\na,b,0.5\na,b,0.5,c\n", "Cannot read"),
        ("name,newer,newer_sure\na,b,0.5,c\na,b,0.5\n", "Cannot read"),
        ("name,newer,newer_sure\na,b,0.5\na,b,95\n", "Row 2"),
        ("name,newer,newer_sure\na,b,\n", "Row 1"),
        ("name,newer,newer_sure\na,,0.5\n", "Row 1"),
    ],
)
def test_a_file_that_cannot_be_ranked_says_why(tmp_path, text, message):
    with pytest.raises(SystemExit, match=message):
        rank(write(tmp_path, text))


def test_a_missing_file_says_so(tmp_path):
    with pytest.raises(SystemExit, match="No such file"):
        rank(tmp_path / "none.csv")


def test_the_published_names_give_the_result_on_the_site():
    found = json.loads(json.dumps(summary(pd.read_parquet(ROOT / "results/photo_names.parquet"))))
    shown = json.loads((ROOT / "site/data/meta.json").read_text())["second_look"]
    assert found == shown


def test_published_names_hide_vulnerable_species_and_the_record():
    d = pd.DataFrame({"truth": ["a", "b"], "given": ["b", "b"], "newer": ["c", "b"], "key": [1, 2]})
    d[["sure", "newer_sure", "altered", "squares_away", "known"]] = 0.5
    taxa = pd.DataFrame({"name": ["a", "b", "z"], "shielded": [None, "nest", "nest"]})
    found = publishable(d.assign(repeated=False, lon=5.1), taxa)
    code = "vulnerable species 1"
    assert found[["truth", "given", "newer"]].to_numpy().tolist() == [["a", code, "c"], [code] * 3]
    assert not {"key", "lon"} & set(found)
