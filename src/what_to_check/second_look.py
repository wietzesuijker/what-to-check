"""Does a newer photo model show which confident names to check first?

BioCLIP 2 names a photo, and its name counts as approved from 90% confidence. BioCLIP 2.5 then names
the same photo. The second look puts photos where the two disagree first, most confident newer name
on top, and then the rest by the newer model's doubt. The truth is the name on iNaturalist.

This order was chosen on the two samples of photo_test.py. Fixed before the photos of a third sample
were fetched: with 1% of the approved photos checked it must find at least 35% of the mistakes, with
the lower end of the 95% interval above 25%, and more than the older model's own doubt and than the
newer model's doubt, both with an interval above zero.

Without a newer model, BioCLIP 2 can look again itself, at two altered copies of each photo. The
names it is least sure of on those copies come first. This too was chosen on the first two samples.
Fixed before the copies of the third were scored: with 5% checked it must find at least 33% of the
mistakes and at least 10 points more than the model's own doubt, with an interval above zero.

The place can be added to that doubt: how far the name is from its nearest expert-approved record,
and how many of those records there are. The weights were fitted on the first two samples. Fixed
before the third was combined with place: with 1% checked it must find at least 28% of the mistakes
and more than the altered copies alone, with an interval above zero. The order without the distance
was added afterwards, to see what the distance adds. Its weights come from the same two samples.
Run as: python -m what_to_check.second_look <step> data, with the steps fetch, older, altered, newer
and result in that order. The steps older, altered and newer also need torch and open_clip. The
last step also writes the names both models gave to results/photo_names.parquet. That file alone
gives the same result: python -m what_to_check.second_look recount results/photo_names.parquet
"""

from __future__ import annotations

import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import pandas as pd

from what_to_check import photo_test
from what_to_check.rank import disagreements_first

APPROVED = 0.9
EFFORTS = (0.01, 0.05)
MIDDLE = 0.75
DRAWS = 2000
SEED = 1
FARTHEST = 40
FEW = 50
WEIGHTS = (-0.97893974, 0.69869032, -0.29521767)
WITHOUT_DISTANCE = (-0.98334819, 0, -0.47818354)
SEEN = ["truth", "lon", "lat", "date"]
PUBLISHED = Path("results/photo_names.parquet")
NAMES = ["truth", "given", "newer"]
SCORES = ["sure", "newer_sure", "altered", "squares_away", "known", "repeated"]


def terms(d: pd.DataFrame) -> list[pd.Series]:
    """What WEIGHTS weigh: the altered copies, the distance and the number of expert records."""
    sure = d.altered.clip(1e-9, 1 - 1e-7)
    return [np.log(sure / (1 - sure)), np.log1p(d.squares_away), np.log1p(d.known)]


def doubt(d: pd.DataFrame, weights: tuple = WEIGHTS) -> np.ndarray:
    return sum(w * term for w, term in zip(weights, terms(d), strict=True)).to_numpy()


def orders(d: pd.DataFrame) -> dict[str, np.ndarray]:
    """Six orders in which to check approved names: row numbers, the first to check on top."""
    return {
        "own": np.argsort(d.sure.to_numpy(), kind="stable"),
        "altered": np.argsort(d.altered.to_numpy(), kind="stable"),
        "placed": np.argsort(-doubt(d), kind="stable"),
        "counted": np.argsort(-doubt(d, WITHOUT_DISTANCE), kind="stable"),
        "newer": np.argsort(d.newer_sure.to_numpy(), kind="stable"),
        "second": disagreements_first(d.given, d.newer, d.newer_sure),
    }


def report(d: pd.DataFrame) -> dict:
    """The share of the mistakes that each order finds, with its 95% interval over species."""
    photos, d = len(d), d[d.sure >= APPROVED].reset_index(drop=True)
    wrong = (d.given != d.truth).to_numpy()
    species, names = pd.factorize(d.truth)
    draws = np.random.default_rng(SEED).multinomial(
        len(names), np.full(len(names), 1 / len(names)), size=DRAWS
    )

    def drawn(mask: np.ndarray) -> np.ndarray:
        return draws @ np.bincount(species, mask, len(names))

    def ends(x: np.ndarray) -> list[float]:
        return [float(v) for v in np.nanquantile(x, [0.025, 0.975])]

    every, efforts = drawn(wrong), []
    for part in EFFORTS:
        n, row, shares = round(part * len(d)), {}, {}
        for name, order in orders(d).items():
            found = np.zeros(len(d), bool)
            found[order[:n]] = True
            found &= wrong
            with np.errstate(invalid="ignore"):  # a draw can hold no mistakes
                shares[name] = drawn(found) / every
            row[name] = {
                "found": int(found.sum()),
                "few": int((found & (d.known < FEW)).sum()),
                "share": [float(found.sum() / wrong.sum()), *ends(shares[name])],
            }
        gain = {name: ends(shares["second"] - shares[name]) for name in ("own", "newer")}
        gain["altered"] = ends(shares["altered"] - shares["own"])
        gain["placed"] = ends(shares["placed"] - shares["altered"])
        gain["distance"] = ends(shares["placed"] - shares["counted"])
        efforts.append({"part": part, "checked": n, **row, "gain": gain})
    return {
        "photos": photos,
        "approved": len(d),
        "wrong": int(wrong.sum()),
        "species": int(d.truth[wrong].nunique()),
        "differ": int((d.given != d.newer).sum()),
        "shared": int((wrong & (d.given == d.newer)).sum()),
        "efforts": efforts,
    }


def misnamed(d: pd.DataFrame) -> pd.Series:
    """Photos of species the older model gets wrong at least half the time, often a new name."""
    wrong = (d.given != d.truth).groupby(d.truth)
    return (wrong.transform("mean") >= 0.5) & (wrong.transform("size") >= 3)


def mirror(image):
    return image.transpose(0)  # FLIP_LEFT_RIGHT in PIL


def middle(image):
    """The square in the middle of a photo, with 75% of its shorter side."""
    side = round(min(image.size) * MIDDLE)
    x, y = (image.width - side) // 2, (image.height - side) // 2
    return image.crop((x, y, x + side, y + side))


def alter(root: Path) -> None:
    """How sure BioCLIP 2 stays of its approved names on a mirrored copy and on the middle."""
    names, photo, chances = photo_test.namer(root, "bioclip-2")
    at = {name: i for i, name in enumerate(names)}
    d = pd.read_parquet(root / "older.parquet").query("p1 >= @APPROVED")
    copies, sure = (mirror, middle), []
    with ThreadPoolExecutor(8) as pool:
        for start in range(0, len(d), 32):
            part = d.iloc[start : start + 32]
            images = [im for c in copies for im in pool.map(photo, part.key, [c] * len(part))]
            found = chances(images).reshape(len(copies), len(part), -1).mean(0)
            sure += found[range(len(part)), [at[name] for name in part.s1]].tolist()
    d[["key"]].assign(altered=sure).to_parquet(root / "altered.parquet")


def load(root: Path) -> pd.DataFrame:
    def named(file: str, name: str, sure: str) -> pd.DataFrame:
        d = pd.read_parquet(root / f"{file}.parquet", columns=["key", "s1", "p1"])
        return d.rename(columns={"s1": name, "p1": sure})

    sample = pd.read_parquet(root / "sample.parquet", columns=["key", *SEEN])
    sample["day"] = pd.to_datetime(sample.date.str[:10]).dt.day_of_year
    older, newer = named("older", "given", "sure"), named("guess", "newer", "newer_sure")
    altered = pd.read_parquet(root / "altered.parquet")
    d = sample.merge(older, on="key").merge(newer, on="key").merge(altered, on="key", how="left")
    places = pd.read_parquet(root / "places.parquet")
    x, y = (np.floor(d[c] * 20 + 1e-6).astype(int) for c in ("lon", "lat"))
    d["squares_away"] = photo_test.away(d.given, x, y, places, FARTHEST)
    d["known"] = d.given.map(places.groupby("species").n.sum()).fillna(0)
    return d


def summary(d: pd.DataFrame) -> dict:
    """The report over all photos, and without three kinds that could flatter an order."""
    odd = misnamed(d)
    return report(d) | {
        "misnamed": int(d.truth[odd].nunique()),
        "without_misnamed": report(d[~odd]),
        "without_repeated": report(d[~d.repeated]),
        "without_few": report(d[d.known >= FEW]),
    }


def publishable(d: pd.DataFrame, taxa: pd.DataFrame) -> pd.DataFrame:
    """No record number, date or place, and a code for the name of a vulnerable species."""
    shielded = set(taxa.name[taxa.shielded.notna()])
    hidden = [name for name in pd.unique(d[NAMES].to_numpy().ravel()) if name in shielded]
    codes = {name: f"vulnerable species {i}" for i, name in enumerate(hidden, 1)}
    return d[NAMES + SCORES].assign(**{c: d[c].replace(codes) for c in NAMES})


if __name__ == "__main__":
    step, data = sys.argv[1], Path(sys.argv[2])
    earlier, third = [data / "photo_test", data / "photo_test_2"], data / "photo_test_3"
    # The weights are fitted on the first two samples, so those need the same names and copies.
    if step == "fetch":
        photo_test.again(earlier, third)
        photo_test.fetch(data, third)
    elif step == "older":
        for root in [*earlier, third]:
            photo_test.guess(root, "bioclip-2", "older")
    elif step == "altered":
        for root in [*earlier, third]:
            alter(root)
    elif step == "newer":
        photo_test.guess(third)
    elif step == "result":
        d = load(third)
        files = [root / "sample.parquet" for root in earlier]
        first = pd.concat(pd.read_parquet(file, columns=SEEN) for file in files)
        first["day"] = pd.to_datetime(first.date.str[:10]).dt.day_of_year
        d["repeated"] = photo_test.repeated(d, first)
        taxa = pd.read_parquet(data / "taxa.parquet", columns=["name", "shielded"])
        PUBLISHED.parent.mkdir(exist_ok=True)
        publishable(d, taxa).to_parquet(PUBLISHED, index=False)
        found = summary(d)
        (data / "second_look.json").write_text(json.dumps(found))
        print(json.dumps(found, indent=1))
    elif step == "recount":
        print(json.dumps(summary(pd.read_parquet(data)), indent=1))
    else:
        raise SystemExit(__doc__)
