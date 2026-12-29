import json

import numpy as np
import pandas as pd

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
