"""Species that the archive records under a newer name than the lists use.

The register and the NDFF list may still have Accipiter gentilis when the archive writes Astur
gentilis. Older snapshots hold the same records under the older name, so they link the two. The
newer name then gets the shield, Dutch name and status of the older one.

Run as: python -m what_to_check.renamed data
"""

from __future__ import annotations

import sys
from pathlib import Path

import duckdb
import pandas as pd

from what_to_check.lists import binomial

SHIELD_SHARE = 0.5
MOVED_SHARE = 0.95
MIN_LINKS = 20
# Names on the NDFF list, by the name the archive uses, that no snapshot links.
SAME = {
    "Aconitum lycoctonum": "Aconitum vulparia",
    "Agriades optilete": "Plebejus optilete",
    "Anacamptis laxiflora": "Orchis laxiflora",
    "Boletus erythropus": "Neoboletus erythropus",
    "Cortinarius calochrous": "Cortinarius callochrous",
    "Geopora semi-immersa": "Sepultariella semiimmersa",
}
STATUS = ["dutch", "red_list", "red_decree", "invasive", "exotic"]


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


def pass_on(taxa: pd.DataFrame, links: pd.DataFrame) -> pd.DataFrame:
    """Give the archive's newer names what the lists say under the older ones.

    The shield passes on when at least half of a name's linked records had a shielded name. Dutch
    name and status pass on only when a whole species moved, so not to a part that was split off.
    Two names that the register both knows are two species to it, so nothing passes between them.
    """
    links = links.assign(now=links.now.map(binomial)).dropna(subset="now")
    links = links.groupby(["now", "old"], as_index=False).n.sum()
    links["share"] = links.n / links.groupby("now").n.transform("sum")
    links["back"] = links.n / links.groupby("old").n.transform("sum")
    known = taxa.set_index("name")
    registered = known.index[known.group.notna()]
    links = links[~(links.now.isin(registered) & links.old.isin(registered))]

    shielded = links[
        links.old.isin(known.index[known.shielded.notna()]) & (links.share >= SHIELD_SHARE)
    ][["now", "old"]]
    same = [(now, old) for now, old in SAME.items() if old in known.index]
    shielded = pd.concat([shielded, pd.DataFrame(same, columns=["now", "old"])])
    level = shielded.now.map(known.species).fillna(shielded.now)
    level = pd.Series(shielded.old.map(known.shielded).to_numpy(), index=level)
    # "map" sorts before "record" and is the stricter of the two.
    level = level.groupby(level=0).min()
    moved = (
        links[
            links.old.isin(registered)
            & (links[["share", "back"]].min(axis=1) >= MOVED_SHARE)
            & (links.n >= MIN_LINKS)
        ]
        .set_index("now")
        .old
    )

    new = sorted((set(level.index) | set(moved.index)) - set(known.index))
    new = pd.DataFrame({"name": new, "species": new, "exotic": False, "invasive": False})
    taxa = pd.concat([taxa, new], ignore_index=True)
    taxa["shielded"] = taxa.shielded.fillna(taxa.species.map(level))
    rows = taxa.name.isin(moved.index)
    taxa.loc[rows, STATUS] = known.loc[taxa.name[rows].map(moved), STATUS].to_numpy()
    return taxa


def main(data: Path) -> None:
    taxa = pd.read_parquet(data / "taxa.parquet")
    passed = pass_on(taxa, links(data))
    before = set(taxa.species[taxa.shielded.notna()])
    print(sorted(set(passed.species[passed.shielded.notna()]) - before))
    passed.to_parquet(data / "taxa.parquet")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
