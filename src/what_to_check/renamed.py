"""Shield species that the archive records under a newer name than the lists use.

The register and the NDFF list may still have Accipiter gentilis when the archive writes Astur
gentilis. Older snapshots hold the same records under the older name, so they link the two.

Run as: python -m what_to_check.renamed data
"""

from __future__ import annotations

import sys
from pathlib import Path

import duckdb
import pandas as pd

from what_to_check.lists import binomial

SHARE = 0.5


def links(data: Path) -> pd.DataFrame:
    """Count, per archive name and older species, how often a record carried both."""
    snapshots = sorted(str(p) for p in data.glob("snapshot20*.parquet"))
    if not snapshots:
        raise FileNotFoundError(f"no snapshots in {data}")
    db = duckdb.connect()
    db.execute(f"SET threads = 4; SET memory_limit = '5GB'; SET temp_directory = '{data / 'tmp'}'")
    return db.execute(
        f"""
        SELECT o.name AS now, s.species AS old, count(*) AS n
        FROM read_parquet($files) s JOIN '{data}/obs/occurrence.parquet' o USING (id)
        WHERE s.species IS NOT NULL GROUP BY ALL
        """,
        {"files": snapshots},
    ).df()


def shield_renamed(taxa: pd.DataFrame, links: pd.DataFrame) -> pd.DataFrame:
    """Pass on the shield where at least half of a name's linked records had a shielded name.

    Two names that the register both knows are two species to it, so the shield does not pass
    between them.
    """
    links = links.assign(now=links.now.map(binomial)).dropna(subset="now")
    links = links.groupby(["now", "old"], as_index=False).n.sum()
    links["share"] = links.n / links.groupby("now").n.transform("sum")
    known = taxa.set_index("name")
    links = links[links.old.isin(known.index[known.shielded.notna()]) & (links.share >= SHARE)]
    registered = set(known.index[known.group.notna()])
    links = links[~(links.now.isin(registered) & links.old.isin(registered))]
    level = links.now.map(known.species).fillna(links.now)
    level = pd.Series(links.old.map(known.shielded).to_numpy(), index=level)
    # "map" sorts before "record" and is the stricter of the two.
    level = level.groupby(level=0).min()
    new = pd.DataFrame({"name": sorted(set(level.index) - set(known.index))})
    taxa = pd.concat([taxa, new.assign(species=new.name, exotic=False)], ignore_index=True)
    taxa["shielded"] = taxa.shielded.fillna(taxa.species.map(level))
    return taxa


def main(data: Path) -> None:
    taxa = pd.read_parquet(data / "taxa.parquet")
    shielded = shield_renamed(taxa, links(data))
    before = set(taxa.species[taxa.shielded.notna()])
    print(sorted(set(shielded.species[shielded.shielded.notna()]) - before))
    shielded.to_parquet(data / "taxa.parquet")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
