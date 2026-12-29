import json

import duckdb
import numpy as np
import pandas as pd
import pytest

from what_to_check import build, phenology


def test_species_trends_detects_expert_only_tail_widening():
    # Synthetic species: constant true season (days 100..220) across 2015-2025.
    # From 2019 onward, peak days (120..200) shift progressively to automatic approval,
    # while tail days (100, 220) stay expert-approved.
    rows = []
    for year in range(2015, 2026):
        auto_frac = 0.0 if year <= 2017 else min(0.85, (year - 2017) * 0.12)
        for day in range(100, 221, 10):
            n_all = 40 if 120 <= day <= 200 else 10
            if 120 <= day <= 200:
                n_exp = max(1, round(n_all * (1 - auto_frac)))
            else:
                n_exp = n_all
            rows.append((year, "Aglais io", "butterflies", day, n_all, n_exp))
    hist = pd.DataFrame(rows, columns=["year", "species", "group", "day_start", "n_all", "n_exp"])
    trends = phenology.species_trends(hist)
    assert len(trends) == 1
    row = trends.iloc[0]
    # True season did not change at all: all-records slopes are zero.
    assert abs(row.onset_all) < 0.01
    assert abs(row.width_all) < 0.01
    # Expert-only subset widens substantially and shifts earlier as peak is automated.
    assert row.onset_bias < -5.0
    assert row.width_bias > 10.0
    assert row.d_auto > 0.5


def test_weighted_quantiles_exact_on_known_distribution():
    days = np.array([60, 120, 180, 240, 300])
    weights = np.array([1, 4, 10, 4, 1])
    assert phenology.weighted_quantiles(days, weights) == (120.0, 240.0)


def test_build_embeds_phenology_json_when_present(tmp_path):
    from test_build import example

    data, out = tmp_path / "data", tmp_path / "site"
    example(data)
    stub = {"years": [2015, 2025], "photos": {"high_growth": {"species": 1}}}
    (data / "phenology.json").write_text(json.dumps(stub))
    build.main(data, out, "2026-12-22")
    meta = json.loads((out / "meta.json").read_text())
    assert meta["phenology"] == stub


def archive():
    """A species whose mid-season photos turn automatic in 2018, and decoys that must not count."""
    rows = []

    def add(species, year, day, copies, experts, observer="a", photos=1, **other):
        rows.extend(
            {
                "species": species,
                "group": "moths" if species == "steady" else "butterflies",
                "year": year,
                "day_start": day,
                "day_end": day,
                "expert": copy < experts,
                "automatic": copy >= experts,
                "observer": observer,
                "photos": photos,
                "shielded": "nest" if species == "shielded" else None,
            }
            | other
            for copy in range(copies)
        )

    for year in range(2015, 2026):
        for day in range(100, 221, 10):
            middle = year >= 2018 and 120 <= day <= 200
            add("changing", year, day, 10, 2 if middle else 10)
            add("shielded", year, day, 10, 2 if middle else 10)
            add("steady", year, day, 10, 10, observer=f"new{year}")
        if year >= 2018:
            add("changing", year, 300, 130, 0, photos=0)
        add("changing", year, 60, 50, 50, day_end=90)
        add("changing", year, 60, 50, 0, automatic=False)
    add("changing", 2025, 90, 4, 3)
    for year in (2015, 2016, 2024, 2025):
        add("brief", year, 150, 20, 20, observer=f"new{year}")
    for year in range(2015, 2026):
        add("rarely checked", year, 150, 40, 14, observer=f"new{year}")
        add("winter", year, 20, 40, 40, observer=f"new{year}")
    add("steady", 2015, 150, 9, 9, observer="almost")
    add("steady", 2025, 150, 9, 9, observer="almost")
    records = pd.DataFrame(rows).rename_axis("id").reset_index()
    db = duckdb.connect()
    db.register("frame", records)
    db.execute("CREATE TABLE records AS SELECT * EXCLUDE (photos) FROM frame")
    db.execute("CREATE TABLE media AS SELECT id, photos FROM frame")
    return db


def test_result_counts_only_approved_photos_of_one_day_and_no_shielded_species():
    found = phenology.result(archive())
    photos = found["photos"]
    assert photos["all"]["species"] == 2
    assert photos["high_growth"]["species"] == 1
    assert (photos["longer"], photos["shorter"]) == (0.5, 0.0)
    assert [row[:2] for row in photos["groups"]] == [["butterflies", 1], ["moths", 1]]
    assert photos["high_growth"]["onset_bias"][0] < -5
    assert photos["high_growth"]["width_bias"][0] > 10
    assert abs(photos["thinned"]["width_bias"]) < photos["high_growth"]["width_bias"][0] / 2
    assert abs(photos["thinned"]["onset_bias"]) < -photos["high_growth"]["onset_bias"][0] / 2
    # Only one observer is there in both periods, and that one never saw the steady species.
    assert found["veterans"]["observers"] == 1
    assert found["veterans"]["all"]["species"] == 1
    # Three of four early photos, and 38 of 110 between the 10% and 90% dates.
    assert found["within_observer"]["all"] == {
        "pairs": 1,
        "observers": 1,
        "core": 0.3455,
        "tail": 0.75,
        "ratio": 2.17,
    }
    years = {year: rest for year, *rest in found["by_year"]}
    assert years[2015] == [2, 0.0, 0.0]
    assert years[2025] == [2, round(73 / 134 / 2, 4), 5.0]


def yearly_of(*trends):
    """Species whose expert trend is a straight line and whose trend over all photos is flat."""
    years = np.arange(11.0)
    return np.stack([[0 * years, t * years, 0 * years, -t * years] for t in trends])


def test_median_and_its_margin_follow_the_middle_species():
    found = phenology.medians(yearly_of(0, 0.1, 0.2, 0.3, 10), np.random.default_rng(1))
    middle, low, high = found["onset_bias"]
    assert middle == 2.0
    assert low < 2.0 < high
    assert found["width_expert"][0] == found["width_bias"][0] == -2.0
    assert found["onset_all"] == [0.0, 0.0, 0.0]


def test_margin_grows_when_one_year_moves_every_species():
    calm = yearly_of(*[0.2] * 200)
    warm = calm.copy()
    warm[:, 1, 10] += 30
    steady = phenology.medians(calm, np.random.default_rng(1))["onset_bias"]
    moved = phenology.medians(warm, np.random.default_rng(1))["onset_bias"]
    assert steady == [2.0, 2.0, 2.0]
    assert moved[1] <= 2.0
    assert moved[2] > moved[0] > 5


def test_a_missing_year_does_not_change_a_straight_trend():
    yearly = yearly_of(0.5)
    yearly[..., [0, 4]] = np.nan
    assert phenology.slopes(yearly, np.ones(11))[0].tolist() == pytest.approx([0, 5, 0, -5])


def test_no_species_is_an_error():
    with pytest.raises(ValueError, match="no species left"):
        phenology._summarise(phenology.species_trends(pd.DataFrame()), np.random.default_rng(1))
