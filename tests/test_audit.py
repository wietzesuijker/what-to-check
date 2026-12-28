import numpy as np
import pandas as pd
import pytest

from what_to_check.audit import draw, estimate, settle
from what_to_check.score import read_answers, score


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
    assert got["unsure"] == 1 and got["judged"] == 2 and got["rate"] == pytest.approx(10 / 55)
    with pytest.raises(ValueError):
        estimate(pd.DataFrame([("rest", "maybe")], columns=["stratum", "answer"]), sizes)
    with pytest.raises(ValueError):
        estimate(pd.DataFrame([("rest", "correct")], columns=["stratum", "answer"]), sizes)
    with pytest.raises(ValueError):
        draw(population(100), 90, 20, 0.5, seed=1)


def test_experts_who_disagree_leave_a_record_undecided():
    rows = [(1, "wrong"), (1, "wrong"), (2, "wrong"), (2, "correct"), (3, "unsure"), (3, "correct")]
    got = settle(pd.DataFrame(rows, columns=["id", "answer"])).set_index("id").answer
    assert got.to_dict() == {1: "wrong", 2: "unsure", 3: "correct"}


def test_score_joins_the_downloaded_answers_to_the_sample():
    audit = pd.DataFrame({"id": [1, 2, 3], "group": "bees", "stratum": ["high", "rest", "rest"]})
    audit = audit.assign(size_high=10, size_rest=90)
    mine = pd.DataFrame({"id": [1, 2], "answer": ["wrong", "correct"], "archive": "2026-12-22"})
    mine = mine.assign(level="good")
    novice = mine.assign(answer="correct", level="some")
    (row,) = score(audit, [mine, novice]).to_dict("records")
    assert (row["drawn"], row["judged"], row["rate"]) == (3, 2, pytest.approx(0.1))
    with pytest.raises(ValueError):
        score(audit, [mine.assign(id=[1, 9])])
    with pytest.raises(ValueError):
        score(audit, [mine.assign(level="expert")])
    with pytest.raises(ValueError, match="level"):
        score(audit, [mine.drop(columns="level")])
    with pytest.raises(ValueError, match="knows the group"):
        score(audit, [novice])


def test_score_also_gives_the_rate_if_every_unclear_record_were_wrong():
    audit = pd.DataFrame({"id": [1, 2], "group": "bees", "stratum": "rest"})
    audit = audit.assign(size_high=0, size_rest=100)
    mine = pd.DataFrame({"id": [1, 2], "answer": ["unsure", "correct"], "archive": "2026-12-22"})
    (row,) = score(audit, [mine.assign(level="good")]).to_dict("records")
    assert (row["rate"], row["unsure_wrong"]) == (0, 0.5)


@pytest.mark.parametrize(
    "separator,encoding,archive",
    [(",", "utf-8", "2026-12-22"), (";", "cp1252", "22-12-2026"), (";", "utf-8-sig", "2026-12-22")],
)
def test_answers_are_read_the_same_after_dutch_excel_saved_them(
    tmp_path, separator, encoding, archive
):
    header = ["id", "group", "species", "answer", "archive", "level", "other"]
    row = ["1", "bees", "Andrena barbilabris", "wrong", archive, "good", "Reuzenzandbij, geïnd"]
    row[6] = f'"{row[6]}"'
    path = tmp_path / "answers.csv"
    path.write_text("\n".join(separator.join(line) for line in (header, row)), encoding=encoding)
    (read,) = read_answers(path).to_dict("records")
    assert (read["id"], read["answer"], read["archive"]) == (1, "wrong", "2026-12-22")
    assert read["other"] == "Reuzenzandbij, geïnd"
