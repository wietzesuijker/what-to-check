import csv
import json
from pathlib import Path

DATA = Path(__file__).parents[1] / "site/data"


def texts(value) -> set[str]:
    if isinstance(value, str):
        return {value}
    if isinstance(value, dict):
        value = [*value, *value.values()]
    return set().union(*map(texts, value)) if isinstance(value, list) else set()


def test_no_published_file_but_the_name_search_holds_a_shielded_species():
    names = json.loads((DATA / "species.json").read_text())
    shielded = {name for name, _, group in names if group is None}
    shown = {name for name, _, group in names if group is not None}
    assert shielded
    files = {p: texts(json.loads(p.read_text())) for p in DATA.rglob("*.json")}
    del files[DATA / "species.json"]
    assert shown & set().union(*files.values())
    assert {p.name: found for p, t in files.items() if (found := t & shielded)} == {}


def test_the_table_per_species_leaves_shielded_species_out():
    names = json.loads((DATA / "species.json").read_text())
    shielded = {name for name, _, group in names if group is None}
    with (DATA.parents[1] / "results/approval_by_species.csv").open(encoding="utf8") as file:
        rows = list(csv.DictReader(file))
    shown = {row["species"] for row in rows}
    assert len(shown) == len(rows) > 20_000
    for row in rows:
        shown.update(row["other_archive_names"].split("; "))
    assert not shown & shielded
