import numpy as np
import pandas as pd
import pytest

from what_to_check.audit import draw, estimate


def population(n=20_000):
    return pd.DataFrame({"id": np.arange(n), "risk": np.random.default_rng(1).random(n).round(2)})


def test_draw_is_repeatable_and_ignores_input_order():
    records = population()
    first, sizes = draw(records, 100, 100, 0.05, seed=7)
    second, _ = draw(records.sample(frac=1, random_state=3), 100, 100, 0.05, seed=7)
    assert first.id.tolist() == second.id.tolist()
    assert first.id.is_unique and len(first) == 200
    assert sizes == {"high": 1000, "rest": 19_000}
    assert first[first.draw == "high"].stratum.eq("high").all()


@pytest.mark.parametrize("rest,high", [(0.01, 0.10), (0.03, 0.30), (0.10, 0.10), (0.20, 0.60)])
def test_interval_covers_known_error_rate(rest, high):
    rng = np.random.default_rng(11)
    hits, runs = 0, 1500
    sizes = {"high": 1000, "rest": 19_000}
    truth = (high * 1000 + rest * 19_000) / 20_000
    for _ in range(runs):
        in_high = rng.hypergeometric(1000, 19_000, 100)
        counts = {"high": 100 + in_high, "rest": 100 - in_high}
        rows = []
        for stratum, p in (("high", high), ("rest", rest)):
            wrong = rng.hypergeometric(
                round(p * sizes[stratum]),
                sizes[stratum] - round(p * sizes[stratum]),
                counts[stratum],
            )
            rows += [(stratum, "wrong")] * wrong
            rows += [(stratum, "correct")] * (counts[stratum] - wrong)
        got = estimate(pd.DataFrame(rows, columns=["stratum", "answer"]), sizes)
        hits += got["low"] <= truth <= got["high"]
    print(rest, high, hits / runs)
    assert 0.92 <= hits / runs <= 0.99


def test_unsure_is_reported_and_bad_input_refused():
    sizes = {"high": 10, "rest": 90}
    rows = [("high", "wrong"), ("rest", "correct"), ("rest", "unsure")]
    got = estimate(pd.DataFrame(rows, columns=["stratum", "answer"]), sizes)
    assert got["unsure"] == 1 and got["judged"] == 2 and got["rate"] == pytest.approx(0.1)
    with pytest.raises(ValueError):
        estimate(pd.DataFrame([("rest", "maybe")], columns=["stratum", "answer"]), sizes)
    with pytest.raises(ValueError):
        estimate(pd.DataFrame([("rest", "correct")], columns=["stratum", "answer"]), sizes)
    with pytest.raises(ValueError):
        draw(population(100), 90, 20, 0.5, seed=1)
