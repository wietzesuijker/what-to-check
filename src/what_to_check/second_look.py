"""Does a newer photo model show which confident names to check first?

BioCLIP 2 names a photo, and its name counts as approved from 90% confidence. BioCLIP 2.5 then names
the same photo. The second look puts photos where the two disagree first, most confident newer name
on top, and then the rest by the newer model's doubt. The truth is the name on iNaturalist.

This order was chosen on the two samples of photo_test.py. Fixed before the photos of a third sample
were fetched: with 1% of the approved photos checked it must find at least 35% of the mistakes, with
the lower end of the 95% interval above 25%, and more than the older model's own doubt and than the
newer model's doubt, both with an interval above zero.
Run as: python -m what_to_check.second_look <step> data, with the steps fetch, older, newer and
result in that order. The steps older and newer also need torch and open_clip.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

from what_to_check import photo_test

APPROVED = 0.9
EFFORTS = (0.01, 0.05)
DRAWS = 2000
SEED = 1
SEEN = ["truth", "lon", "lat", "date"]


def orders(d: pd.DataFrame) -> dict[str, np.ndarray]:
    """Three orders in which to check approved names: row numbers, the first to check on top."""
    differs = (d.given != d.newer).to_numpy()
    return {
        "own": np.argsort(d.sure.to_numpy(), kind="stable"),
        "newer": np.argsort(d.newer_sure.to_numpy(), kind="stable"),
        "second": np.lexsort((np.where(differs, -d.newer_sure, d.newer_sure), ~differs)),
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
                "share": [float(found.sum() / wrong.sum()), *ends(shares[name])],
            }
        gain = {name: ends(shares["second"] - shares[name]) for name in ("own", "newer")}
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


def load(root: Path) -> pd.DataFrame:
    def named(file: str, name: str, sure: str) -> pd.DataFrame:
        d = pd.read_parquet(root / f"{file}.parquet", columns=["key", "s1", "p1"])
        return d.rename(columns={"s1": name, "p1": sure})

    sample = pd.read_parquet(root / "sample.parquet", columns=["key", *SEEN])
    sample["day"] = pd.to_datetime(sample.date.str[:10]).dt.day_of_year
    older, newer = named("older", "given", "sure"), named("guess", "newer", "newer_sure")
    return sample.merge(older, on="key").merge(newer, on="key")


if __name__ == "__main__":
    step, data = sys.argv[1], Path(sys.argv[2])
    earlier, third = [data / "photo_test", data / "photo_test_2"], data / "photo_test_3"
    if step == "fetch":
        photo_test.again(earlier, third)
        photo_test.fetch(data, third)
    elif step == "older":
        photo_test.guess(third, "bioclip-2", "older")
    elif step == "newer":
        photo_test.guess(third)
    elif step == "result":
        d = load(third)
        odd = misnamed(d)
        files = [root / "sample.parquet" for root in earlier]
        first = pd.concat(pd.read_parquet(file, columns=SEEN) for file in files)
        first["day"] = pd.to_datetime(first.date.str[:10]).dt.day_of_year
        again = photo_test.repeated(d, first)
        found = report(d) | {
            "misnamed": int(d.truth[odd].nunique()),
            "without_misnamed": report(d[~odd]),
            "without_repeated": report(d[~again]),
        }
        (data / "second_look.json").write_text(json.dumps(found))
        print(json.dumps(found, indent=1))
    else:
        raise SystemExit(__doc__)
