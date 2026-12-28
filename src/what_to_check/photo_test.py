"""Do the rules for place and season find wrong photo suggestions that confidence does not show?

Dutch iNaturalist photos taken from March 2026 on, after the weights of BioCLIP 2.5 were published
on 10 February 2026, so the model cannot have learned from them. The rules look at the species the
model suggests, against what experts had approved on Observation.org by the end of 2025. Fixed
before the photos were fetched: the test passes if, within tenths by confidence, flagged suggestions
are wrong more than twice as often, at the lower end of the 95% interval. All other comparisons came
afterwards.

A second sample then tested what came afterwards. Fixed before its photos were fetched: when experts
look at 5% of the photos, the order by confidence and distance must find at least 2 points more of
the mistakes than the order by confidence, with an interval above zero. And from 99% confidence,
flagged suggestions must be wrong more than 5 times as often, at the lower end of the interval.
Run as: python -m what_to_check.photo_test <step> data, with the steps collect, known, fetch, guess,
again, fetch2, guess2 and result in that order. The guess steps also need torch and open_clip.
"""

from __future__ import annotations

import hashlib
import http.client
import json
import shutil
import subprocess
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import pandas as pd

from what_to_check.lists import binomial
from what_to_check.risk import MIN_SEASON, SEASON_DAYS
from what_to_check.status import connect

URL = (
    "https://api.gbif.org/v1/occurrence/search?datasetKey=50c9509d-22c7-4a22-a47d-8c48425ef4a7"
    "&country=NL&mediaType=StillImage&eventDate={}&limit={}&offset={}"
)
DAYS = ("2026-03-01", "2026-12-18")
PHOTOS = 30_000
SEED = 20261228
DRAWS = 2000
# The weights on Hugging Face that gave the published results.
MODELS = {
    "bioclip-2": "2957b322090f9cb17ae72c71981c7218a28d81e0",
    "bioclip-2.5-vith14": "6e3d04e3d6522012c88181085c5ae666e14c45cd",
}
CUTS = (0.9, 0.99)
FINER = 50
# Edges, in squares with an expert's approval, of the bands that hold rarity equal.
BANDS = (-1, 10, 30, 100, 300, 1000, 9999)
# Logistic regression of a mistake on the logit of the confidence and on ln(1 + squares), fitted on
# the first sample and frozen before the model named the photos of the second one.
WEIGHTS = (-0.5018160505716233, 0.8624014652870123)
FARTHEST = 60
EFFORTS = (0.02, 0.05, 0.1, 0.2)
# Lower edges of the rows of the chart on the site, chosen after both samples were seen.
STEPS = (0, 0.5, 0.9, 0.99, 0.999)


def ask(url: str) -> dict:
    for wait in (1, 2, 5, 10, 20, 40, 60, 60):
        answer = subprocess.run(
            ["curl", "-s", "--compressed", "-m", "25", url], capture_output=True
        )
        try:
            found = json.loads(answer.stdout)
        except ValueError:
            found = None
        # When GBIF is busy it answers with a list that holds a message.
        if isinstance(found, dict) and "results" in found:
            return found
        time.sleep(wait)
    raise SystemExit(f"GBIF gave no answer: {url}")


def collect(root: Path) -> None:
    """One request per day and page, as GBIF stalls on pages far into a large result."""
    (root / "pages").mkdir(parents=True, exist_ok=True)

    def page(job: tuple[str, int]) -> list[dict]:
        day, offset = job
        file = root / "pages" / f"{day}-{offset}.json"
        if file.exists():
            return json.loads(file.read_text())
        rows = []
        for r in ask(URL.format(day, 300, offset))["results"]:
            photos = [m.get("identifier", "") for m in r.get("media", [])]
            photos = [url for url in photos if "inaturalist-open-data" in url]
            if photos:
                rows.append(
                    {
                        "key": int(r["key"]),
                        "species": r.get("species"),
                        "lon": r.get("decimalLongitude"),
                        "lat": r.get("decimalLatitude"),
                        "uncertainty": r.get("coordinateUncertaintyInMeters"),
                        "date": r.get("eventDate"),
                        "photo": photos[0],
                    }
                )
        # A page that was cut off must not pass for a whole one after a restart.
        part = file.with_suffix(".part")
        part.write_text(json.dumps(rows))
        part.rename(file)
        return rows

    jobs = []
    for day in pd.date_range(*DAYS).strftime("%Y-%m-%d"):
        jobs += [(day, at) for at in range(0, ask(URL.format(day, 0, 0))["count"], 300)]
    with ThreadPoolExecutor(4) as pool:
        rows = [row for part in pool.map(page, jobs) for row in part]
    pd.DataFrame(rows).drop_duplicates("key").to_parquet(root / "records.parquet")


def known(data: Path, root: Path) -> None:
    """Squares and days with an expert's approval up to 2025, and every species name."""
    with connect(data / "obs", data / "taxa.parquet") as db:
        db.execute("SET threads = 4")
        for name, columns, extra in (
            ("places", "x, y", ""),
            ("days", "day_start AS day", "AND day_start = day_end"),
        ):
            db.execute(f"""COPY (SELECT species, {columns}, count(*)::INT AS n FROM records
                WHERE expert AND year <= 2025 {extra} GROUP BY ALL)
                TO '{root / name}.parquet'""")
        db.execute(f"COPY (SELECT DISTINCT species FROM names) TO '{root / 'names.parquet'}'")


def usable(data: Path, root: Path) -> pd.DataFrame:
    """Records placed well enough, with the archive's name for their species where it has one."""
    d = pd.read_parquet(root / "records.parquet")
    d = d[d.uncertainty.isna() | (d.uncertainty <= 1000)].dropna(subset=["species", "lon", "lat"])
    taxa = pd.read_parquet(data / "taxa.parquet").drop_duplicates("name").set_index("name").species
    name = d.species.map(binomial)
    d["truth"] = name.map(taxa).fillna(name)
    d["named"] = d.truth.isin(pd.read_parquet(root / "names.parquet").species)
    return d


def read_sample(root: Path) -> pd.DataFrame:
    """The drawn photos, with the record's own name as the truth where the archive has it.

    The draw used GBIF's species, which files Eristalis similis under Eristalis pertinax.
    """
    d = pd.read_parquet(root / "sample.parquet")
    taxa = pd.read_parquet(root.parent / "taxa.parquet").drop_duplicates("name")
    name = d.name.map(binomial)
    own = name.map(taxa.set_index("name").species).fillna(name)
    known = own.isin(pd.read_parquet(root / "names.parquet").species)
    return d.assign(truth=own.where(known, d.truth))


def again(earlier: list[Path], new: Path) -> None:
    """The records that were in no earlier sample, to draw a new one from."""
    root = earlier[0]
    new.mkdir(exist_ok=True)
    for name in ("names", "places", "days"):
        shutil.copy(root / f"{name}.parquet", new)
    records = pd.read_parquet(root / "records.parquet")
    used = pd.concat([pd.read_parquet(r / "sample.parquet").key for r in earlier])
    records[~records.key.isin(used)].to_parquet(new / "records.parquet")


def fetch(data: Path, root: Path) -> None:
    d = usable(data, root)
    d = d[d.named].drop(columns="named")
    d = d.sample(min(PHOTOS, len(d)), random_state=SEED)
    (root / "img").mkdir(exist_ok=True)

    def one(row) -> bool:
        file = root / "img" / f"{row.key}.jpg"
        for wait in (1, 4, 15):
            if file.exists():
                return True
            try:
                url = row.photo.replace("/original.", "/medium.")
                with urllib.request.urlopen(url, timeout=60) as answer:
                    part = file.with_suffix(".part")
                    part.write_bytes(answer.read())
                    part.rename(file)
            except (OSError, http.client.HTTPException):
                time.sleep(wait)
        return file.exists()

    with ThreadPoolExecutor(12) as pool:
        d["ok"] = list(pool.map(one, d.itertuples()))
    d.to_parquet(root / "sample.parquet")


def namer(root: Path, name: str):
    """All species names, a loader for one photo, and the model's probability of every name."""
    import open_clip
    import torch
    from huggingface_hub import snapshot_download
    from PIL import Image

    files = ["open_clip_config.json", "open_clip_model.safetensors"]
    weights = snapshot_download(f"imageomics/{name}", revision=MODELS[name], allow_patterns=files)
    hub = f"local-dir:{weights}"
    device = torch.accelerator.current_accelerator(check_available=True) or torch.device("cpu")
    model, _, prepare = open_clip.create_model_and_transforms(hub)
    model, words = model.eval().half().to(device), open_clip.get_tokenizer(hub)
    names = sorted(pd.read_parquet(root / "names.parquet").species)

    def unit(x):
        return torch.nn.functional.normalize(x.float(), dim=-1)

    def photo(key: int, change=lambda image: image):
        return prepare(change(Image.open(root / "img" / f"{key}.jpg").convert("RGB")))

    with torch.inference_mode():
        text = [[f"a photo of {n}." for n in names[i : i + 256]] for i in range(0, len(names), 256)]
        text = torch.cat([unit(model.encode_text(words(part).to(device))) for part in text])

    def chances(images: list):
        with torch.inference_mode():
            seen = unit(model.encode_image(torch.stack(images).half().to(device)))
            return (model.logit_scale.exp().float() * seen @ text.T).softmax(-1)

    return names, photo, chances


def guess(root: Path, name: str = "bioclip-2.5-vith14", file: str = "guess") -> None:
    """The model's first choice among all species names, and its confidence."""
    names, photo, chances = namer(root, name)
    sample = pd.read_parquet(root / "sample.parquet")
    keys, rows = sample[sample.ok].key.tolist(), []
    with ThreadPoolExecutor(8) as pool:
        for at in range(0, len(keys), 64):
            part = keys[at : at + 64]
            sure, which = chances(list(pool.map(photo, part))).max(-1)
            chosen = [names[i] for i in which.tolist()]
            rows += zip(part, sure.tolist(), chosen, strict=True)
    pd.DataFrame(rows, columns=["key", "p1", "s1"]).to_parquet(root / f"{file}.parquet")


def flags(d: pd.DataFrame, places: pd.DataFrame, days: pd.DataFrame) -> np.ndarray:
    """The rules of risk.py, for the suggested species."""
    squares = {s: g[["x", "y"]].to_numpy() for s, g in places.groupby("species")}
    year = {s: np.bincount(g.day - 1, g.n, 366) for s, g in days.groupby("species")}
    near = np.arange(-SEASON_DAYS, SEASON_DAYS + 1)
    found = []
    for s, x, y, day in zip(d.s1, d.x, d.y, d.day, strict=True):
        far = s not in squares or np.abs(squares[s] - (x, y)).max(1).min() >= 2
        off = (
            s in year and year[s].sum() >= MIN_SEASON and not year[s][(day - 1 + near) % 366].sum()
        )
        found.append(far or off)
    return np.array(found, bool)


def interval(counts: np.ndarray, species: np.ndarray, statistic) -> list[float]:
    """A statistic and its 95% interval over species, from counts per species."""
    rng, n = np.random.default_rng(SEED), species.max() + 1
    draws = [statistic(counts[rng.integers(0, n, n)].sum(0)) for _ in range(DRAWS)]
    return [float(statistic(counts.sum(0))), *map(float, np.nanpercentile(draws, [2.5, 97.5]))]


def equal(d: pd.DataFrame, stratum: np.ndarray) -> list[float]:
    """How many times as often flagged suggestions are wrong within strata (Mantel-Haenszel)."""
    species = pd.factorize(d.s1)[0]
    counts = np.zeros((species.max() + 1, stratum.max() + 1, 2, 2))
    np.add.at(counts, (species, stratum, d.flag.astype(int), d.wrong.astype(int)), 1)

    def ratio(c: np.ndarray) -> float:
        n, wrong = c.sum(-1), c[..., 1]
        total = np.maximum(n.sum(-1), 1)
        return (wrong[:, 1] * n[:, 0] / total).sum() / (wrong[:, 0] * n[:, 1] / total).sum()

    return interval(counts, species, ratio)


def parts(d: pd.DataFrame, n: int) -> np.ndarray:
    """The suggestions in ``n`` groups of equal size, by confidence."""
    return pd.qcut(d.p1.rank(method="first"), n, labels=False).to_numpy()


def alike(d: pd.DataFrame) -> np.ndarray:
    """Groups that hold both the confidence and the rarity of the suggested species equal."""
    band = pd.cut(d.squares, BANDS, labels=False).to_numpy()
    return pd.factorize(band * FINER + parts(d, FINER))[0]


def checks(d: pd.DataFrame) -> dict:
    """What a check of the flagged suggestions finds, and one of as many least confident ones."""
    d = d.reset_index(drop=True)
    flag, wrong, species = d.flag.to_numpy(), d.wrong.to_numpy(), pd.factorize(d.s1)[0]
    low = np.zeros(len(d), bool)
    low[np.argsort(d.p1.to_numpy(), kind="stable")[: flag.sum()]] = True
    columns = (flag, flag & wrong, ~flag, ~flag & wrong, low & wrong, wrong, flag & low & wrong)
    counts = np.stack([np.bincount(species, c, species.max() + 1) for c in columns], 1)
    return {
        "suggestions": len(d),
        "wrong": int(wrong.sum()),
        "flagged": int(flag.sum()),
        "both": int(columns[-1].sum()),
        "if_flagged": interval(counts, species, lambda c: c[1] / c[0]),
        "otherwise": interval(counts, species, lambda c: c[3] / c[2]),
        "rule_finds": interval(counts, species, lambda c: c[1] / c[5]),
        "doubt_finds": interval(counts, species, lambda c: c[4] / c[5]),
        "difference": interval(counts, species, lambda c: (c[1] - c[4]) / c[5]),
    }


def steps(d: pd.DataFrame) -> list[dict]:
    """The share wrong per step of confidence, for flagged suggestions and for the others."""
    step, rows = np.searchsorted(STEPS, d.p1, side="right") - 1, []
    for i, low in enumerate(STEPS):
        found = checks(d[step == i])
        rows.append({"from": low} | {k: found[k] for k in ("flagged", "if_flagged", "otherwise")})
        rows[-1]["others"] = found["suggestions"] - found["flagged"]
    return rows


def terms(d: pd.DataFrame) -> list[pd.Series]:
    """What WEIGHTS weigh: the logit of the confidence and the distance."""
    sure = d.p1.clip(1e-6, 1 - 1e-6)
    return [np.log(sure / (1 - sure)), np.log1p(d.squares_away)]


def effort(d: pd.DataFrame) -> dict:
    """Share of the mistakes found by checking the first photos of two orders."""
    combined = sum(w * term for w, term in zip(WEIGHTS, terms(d), strict=True))
    wrong, species = d.wrong.to_numpy(), pd.factorize(d.s1)[0]
    orders = [np.argsort(by.to_numpy(), kind="stable") for by in (d.p1, -combined)]
    place = [np.argsort(order) for order in orders]
    found = {}
    for share in EFFORTS:
        columns = [wrong, *(wrong & (at < int(share * len(d))) for at in place)]
        counts = np.stack([np.bincount(species, c, species.max() + 1) for c in columns], 1)
        found[str(share)] = {
            "confidence": interval(counts, species, lambda c: c[1] / c[0]),
            "combined": interval(counts, species, lambda c: c[2] / c[0]),
            "difference": interval(counts, species, lambda c: (c[2] - c[1]) / c[0]),
        }
    return found


def matching(d: pd.DataFrame, found: float) -> float:
    """The share of the photos to check by confidence alone to find this share of the mistakes."""
    wrong = d.sort_values("p1", kind="stable").wrong.to_numpy()
    return float((np.argmax(wrong.cumsum() >= found * wrong.sum()) + 1) / len(d))


def repeated(d: pd.DataFrame, first: pd.DataFrame) -> np.ndarray:
    """Photos of a species seen within about a km on the same day in the first sample."""

    def spot(t: pd.DataFrame) -> pd.MultiIndex:
        x, y = (t.lon / 0.015).round(), (t.lat / 0.01).round()
        return pd.MultiIndex.from_arrays([t.truth, t.day, x, y])

    return spot(d).isin(spot(first))


def confirm(root: Path, first: pd.DataFrame) -> dict:
    """The second sample. ``effort``, ``sure`` and ``ratio`` were fixed before it was fetched."""
    d = load(root)
    sure = d[d.p1 >= CUTS[1]]
    again = repeated(d, first)
    share = effort(d)
    return {
        "photos": len(d),
        "wrong": int(d.wrong.sum()),
        "effort": share,
        "matching": matching(d, share["0.05"]["combined"][0]),
        "sure": checks(sure),
        "ratio": equal(sure, np.zeros(len(sure), int)),
        "same_confidence": equal(sure, parts(sure, FINER)),
        "same_rarity": equal(sure, alike(sure)),
        "repeated": float(again.mean()),
        "without_repeated": effort(d[~again].reset_index(drop=True))["0.05"]["difference"],
    }


def away(species, x, y, places: pd.DataFrame, most: int) -> list[int]:
    """Squares to the nearest expert-approved record of each species, `most` if it has none."""
    known = {s: g[["x", "y"]].to_numpy() for s, g in places.groupby("species")}
    return [
        min(most, int(np.abs(known[s] - at).max(1).min())) if s in known else most
        for s, *at in zip(species, x, y, strict=True)
    ]


def load(root: Path) -> pd.DataFrame:
    d = read_sample(root).merge(pd.read_parquet(root / "guess.parquet"))
    places = pd.read_parquet(root / "places.parquet")
    d["x"], d["y"] = (np.floor(d[c] * 20 + 1e-6).astype(int) for c in ("lon", "lat"))
    d["day"] = pd.to_datetime(d.date.str[:10]).dt.day_of_year
    d["wrong"] = d.s1 != d.truth
    d["flag"] = flags(d, places, pd.read_parquet(root / "days.parquet"))
    d["squares"] = d.s1.map(places.groupby("species").size()).fillna(0)
    d["squares_away"] = away(d.s1, d.x, d.y, places, FARTHEST)
    return d


def result(data: Path, root: Path) -> dict:
    d = load(root)
    places, days = (pd.read_parquet(root / f"{name}.parquet") for name in ("places", "days"))
    half = np.array([int(hashlib.sha256(str(k).encode()).hexdigest(), 16) % 2 for k in d.key])
    first = d[half == 0].sort_values("p1", ascending=False)
    right = (1 - first.wrong).cumsum() / np.arange(1, len(first) + 1)
    # The share right jumps about over the first few photos, so it counts from 200 on.
    least = first.p1[(right >= 0.95) & (np.arange(len(first)) >= 200)].min()
    test = d[(half == 1) & (d.p1 >= least)]
    sure = d[d.p1 >= CUTS[0]]

    tenth = parts(test, 10)
    # The model may not know the name the archive uses for these.
    seen = d.groupby("truth").wrong.agg(["mean", "size"])
    misnamed = seen[(seen["mean"] >= 0.5) & (seen["size"] >= 3)].index
    kept = (~test.truth.isin(misnamed)).to_numpy()
    return {
        "photos": len(d),
        "species": int(d.truth.nunique()),
        "right": float(1 - d.wrong.mean()),
        "unnamed": float(1 - usable(data, root).named.mean()),
        "unplaced": float(d.uncertainty.isna().mean()),
        "least": float(least),
        "preset": equal(test, tenth),
        # Tenths still hold unequal confidence: the lowest one starts at `least`.
        "finer": equal(test, parts(test, FINER)),
        "finer_sure": equal(sure, parts(sure, FINER)),
        "season_alone": int((sure.flag & ~flags(sure, places, days[:0])).sum()),
        "misnamed": len(misnamed),
        "without_misnamed": equal(test[kept], tenth[kept]),
        "same_rarity": equal(sure, alike(sure)),
        "cuts": {str(cut): checks(d[d.p1 >= cut]) for cut in CUTS},
    }


if __name__ == "__main__":
    step, data = sys.argv[1], Path(sys.argv[2])
    root, second = data / "photo_test", data / "photo_test_2"
    if step in ("known", "fetch"):
        {"known": known, "fetch": fetch}[step](data, root)
    elif step in ("collect", "guess"):
        {"collect": collect, "guess": guess}[step](root)
    elif step == "again":
        again([root], second)
    elif step == "fetch2":
        fetch(data, second)
    elif step == "guess2":
        guess(second)
    elif step == "result":
        first = load(root)
        found = result(data, root) | {"second": confirm(second, first)}
        found["steps"] = steps(pd.concat([first, load(second)], ignore_index=True))
        (data / "photo_test.json").write_text(json.dumps(found))
        print(json.dumps(found, indent=1))
    else:
        raise SystemExit(__doc__)
