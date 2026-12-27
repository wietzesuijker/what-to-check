"""Compare the names in an older GBIF snapshot with a newer file: which records were renamed?

Records with the same old and new name are counted together, as one name pair.
Run as: python -m what_to_check.compare data/snapshot2023.parquet \
    data/obs/occurrence.parquet data/taxa.parquet data/changes.parquet
"""

from __future__ import annotations

import sys
from pathlib import Path

import duckdb
import pandas as pd

from what_to_check.lists import binomial

# If this share of a species' records moved to one other name, the name changed, not the records.
BULK = 0.5
# The same change made this often is a decision about a name, not about single records.
BATCH = 20


def compare(pairs: pd.DataFrame, taxa: pd.DataFrame) -> pd.DataFrame:
    """Give every name pair a change: same, synonym, renamed, broader or removed.

    ``pairs`` has old, new (missing if the record is gone) and n. ``corrected`` marks single
    records that got another species, without spelling, genus and batch changes. ``batch`` marks
    the last of these, which mix decisions about a name with real mix-ups of two look-alikes.
    """
    accepted = taxa.set_index("name").species

    def resolve(names: pd.Series) -> pd.Series:
        unique = pd.Series(names.dropna().unique(), dtype=object)
        short = unique.map(binomial)
        found = short.map(accepted).fillna(short)
        return names.map(dict(zip(unique, found, strict=True)))

    pairs = pairs.assign(was=resolve(pairs.old), now=resolve(pairs.new)).dropna(subset=["was"])
    gone = pairs.new.isna()
    broad = ~gone & pairs.now.isna()
    same = pairs.was == pairs.now
    moved = ~gone & ~broad & ~same
    # Broader and removed records say nothing about a new name, so they are not in the total.
    total = pairs.was.map(pairs[same | moved].groupby("was").n.sum())
    size = pairs.groupby(["was", "now"]).n.transform("sum")
    in_bulk = moved & (size > BULK * total)
    pairs["change"] = "same"
    pairs.loc[moved, "change"] = "renamed"
    pairs.loc[in_bulk, "change"] = "synonym"
    pairs.loc[broad, "change"] = "broader"
    pairs.loc[gone, "change"] = "removed"
    was, now = (pairs[c].fillna("").str.split().str[-1].str[:5] for c in ("was", "now"))
    other = pairs.change.eq("renamed") & (was != now)
    pairs["corrected"] = other & (size < BATCH)
    pairs["batch"] = other & (size >= BATCH)
    return pairs


def main(old: Path, new: Path, taxa: Path, out: Path) -> None:
    pairs = duckdb.sql(f"""SELECT s.name AS old, o.name AS new, count(*) AS n
        FROM '{old}' s LEFT JOIN '{new}' o USING (id)
        WHERE s.name IS NOT NULL GROUP BY ALL""").df()
    result = compare(pairs, pd.read_parquet(taxa))
    result.to_parquet(out, index=False)
    print(result.groupby("change").n.sum().to_string())
    print("corrected", result[result.corrected].n.sum())


if __name__ == "__main__":
    main(*map(Path, sys.argv[1:5]))
