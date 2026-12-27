"""Compare an older copy of the records with today's: which were renamed, broadened or removed?

Run as: python -m what_to_check.compare data/moths2023.parquet data/obs data/taxa.parquet \
    data/moth_changes.parquet
"""

from __future__ import annotations

import sys
from pathlib import Path

import duckdb
import pandas as pd

from what_to_check.lists import binomial

# If this share of a species' records moved to one other name, the name changed, not the records.
BULK = 0.5


def compare(old: pd.DataFrame, new: pd.DataFrame, taxa: pd.DataFrame) -> pd.DataFrame:
    """Give every old species record a change: same, synonym, renamed, broader or removed.

    ``old`` has id and species, ``new`` has id, name and rank as published today.
    """
    accepted = taxa.set_index("name").species
    pairs = old.dropna(subset=["species"]).merge(new, on="id", how="left", indicator=True)

    def resolve(names: pd.Series) -> pd.Series:
        unique = pd.Series(names.dropna().unique())
        short = unique.map(binomial)
        found = short.map(accepted).fillna(short)
        return names.map(dict(zip(unique, found, strict=True)))

    pairs["was"], pairs["now"] = resolve(pairs.species), resolve(pairs.name)
    gone = pairs._merge == "left_only"
    broad = ~gone & pairs.now.isna()
    same = pairs.was == pairs.now
    moved = ~gone & ~broad & ~same
    # Broader and removed records say nothing about a new name, so they are not in the total.
    total = pairs[same | moved].groupby("was").size()
    counts = pairs[moved].groupby(["was", "now"]).size()
    bulk = {pair for pair, n in counts.items() if n > BULK * total[pair[0]]}
    in_bulk = pd.Series([p in bulk for p in zip(pairs.was, pairs.now, strict=True)], pairs.index)
    pairs["change"] = "same"
    pairs.loc[moved, "change"] = "renamed"
    pairs.loc[moved & in_bulk, "change"] = "synonym"
    pairs.loc[broad, "change"] = "broader"
    pairs.loc[gone, "change"] = "removed"
    return pairs[["id", "was", "now", "change"]]


def main(old: Path, obs: Path, taxa: Path, out: Path) -> None:
    new = duckdb.sql(f"""SELECT o.id, o.name, o.rank FROM '{obs}/occurrence.parquet' o
        SEMI JOIN '{old}' m USING (id)""").df()
    result = compare(pd.read_parquet(old), new, pd.read_parquet(taxa))
    result.to_parquet(out)
    print(result.change.value_counts().to_string())
    renamed = result[result.change == "renamed"]
    print(renamed.groupby(["was", "now"]).size().sort_values(ascending=False).head(40).to_string())


if __name__ == "__main__":
    main(*map(Path, sys.argv[1:5]))
