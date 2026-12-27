"""Species names, groups, official Red List categories, invasive and shielded status.

Red Lists come from the decrees in the Staatscourant, names from the Dutch Species Register
(Naturalis, CC BY 4.0), invasive species from GRIIS Netherlands (CC BY 4.0) and species whose
locations are shielded in open data from the NDFF Lijst Kwetsbare Soorten.
Run as: python -m what_to_check.lists data/lists data/taxa.parquet
"""

from __future__ import annotations

import csv
import io
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

import pandas as pd

CATEGORIES = {
    "verdwenen uit nederland": "RE",
    "in het wild verdwenen uit nederland": "REW",
    "ernstig bedreigd": "CR",
    "bedreigd": "EN",
    "kwetsbaar": "VU",
    "gevoelig": "NT",
}
SEVERITY = ["NT", "VU", "EN", "CR", "REW", "RE"]

# The current decree for each species group, with the number of its table in that decree.
DECREES = {
    "mosses": ("stcrt-2015-36471", 1),
    "plants": ("stcrt-2015-36471", 2),
    "grasshoppers": ("stcrt-2015-36471", 4),
    "fish": ("stcrt-2015-36471", 5),
    "birds": ("stcrt-2017-68427", 0),
    "bees": ("stcrt-2018-24897", 0),
    "butterflies": ("stcrt-2019-12182", 0),
    "mammals": ("stcrt-2020-56788", 0),
    "lichens": ("stcrt-2024-7385-n1", 0),
    "hoverflies": ("stcrt-2024-31753", 0),
    "reptiles": ("stcrt-2024-31756", 0),
    "amphibians": ("stcrt-2024-31759", 0),
    "dragonflies": ("stcrt-2026-15470", 0),
}
SOURCES = {
    "nsr.zip": "https://api.biodiversitydata.nl/v2/taxon/dwca/getDataSet/nsr",
    "lks.csv": "https://lks.ndff.nl/versions/1.2.0/downloads/lks-1-2-0.csv",
    "cities500.zip": "https://download.geonames.org/export/dump/cities500.zip",
    "griis.zip": "https://cloud.gbif.org/griis/archive.do?r=griis-nl",
} | {f"{d}.xml": f"https://zoek.officielebekendmakingen.nl/{d}.xml" for d, _ in DECREES.values()}

# The register calls this snake "Gevlekte ringslang", the decree "Ringslang".
SAME_TAXON = {"Natrix helvetica ssp. helvetica": "Natrix helvetica"}

BUTTERFLIES = {"Hesperiidae", "Lycaenidae", "Nymphalidae", "Papilionidae", "Pieridae", "Riodinidae"}
BEES = {"Andrenidae", "Apidae", "Colletidae", "Halictidae", "Megachilidae", "Melittidae"}
BY_FAMILY = {f: "butterflies" for f in BUTTERFLIES} | {f: "bees" for f in BEES}
BY_FAMILY["Syrphidae"] = "hoverflies"
BY_ORDER = {
    "Lepidoptera": "moths",
    "Odonata": "dragonflies",
    "Orthoptera": "grasshoppers",
    "Coleoptera": "beetles",
    "Hemiptera": "bugs",
    "Diptera": "flies",
    "Hymenoptera": "wasps_ants",
}
BY_CLASS = {
    "Aves": "birds",
    "Mammalia": "mammals",
    "Reptilia": "reptiles",
    "Amphibia": "amphibians",
    "Teleostei": "fish",
    "Elasmobranchii": "fish",
    "Petromyzonti": "fish",
    "Chondrostei": "fish",
    "Arachnida": "spiders",
    "Hexapoda": "other_insects",
    "Lecanoromycetes": "lichens",
}
BY_PHYLUM = {
    "Tracheophyta": "plants",
    "Bryophyta": "mosses",
    "Marchantiophyta": "mosses",
    "Anthocerotophyta": "mosses",
    "Mollusca": "molluscs",
}


def binomial(name: str | None) -> str | None:
    """Reduce a name to genus and species. Hybrids, aggregates and unclear names give None."""
    if not isinstance(name, str):
        return None
    name = re.sub(r"\s+\([A-Z][^)]*\)(?=\s+[a-z])", "", name.replace("\ufeff", "").strip())
    words = name.split()
    if len(words) < 2 or re.search(r"[+/×]| x | agg\b| s\.l\.| sp\.|sect\.", name):
        return None
    if not re.fullmatch(r"[A-Z][a-zë-]+", words[0]) or not re.fullmatch(r"[a-zë-]{2,}", words[1]):
        return None
    return f"{words[0]} {words[1]}"


def group_of(phylum: str, class_: str, order: str, family: str, kingdom: str) -> str:
    for table, key in (
        (BY_FAMILY, family),
        (BY_ORDER, order),
        (BY_CLASS, class_),
        (BY_PHYLUM, phylum),
    ):
        if key in table:
            return table[key]
    return "fungi" if kingdom == "Fungi" else "other"


def read_register(archive: Path) -> pd.DataFrame:
    """One row per known name: its accepted species, group and Dutch name."""
    with zipfile.ZipFile(archive) as z:
        taxa, common = (
            pd.read_csv(z.open(n), dtype=str, encoding="utf-8-sig")
            for n in ("Taxa.txt", "Vernacular_Names.txt")
        )
    taxa["name"] = taxa.scientificName.map(binomial)
    accepted = taxa[(taxa.taxonomicStatus == "accepted name") & taxa.name.notna()].copy()
    accepted["group"] = [
        group_of(*row)
        for row in accepted[["phylum", "class", "order", "family", "kingdom"]].itertuples(
            index=False
        )
    ]
    dutch = common[(common.language == "Dutch") & (common.isPreferredName == "true")]
    accepted["dutch"] = accepted.taxonID.map(
        dutch.drop_duplicates("taxonID").set_index("taxonID").vernacularName
    )
    accepted["exotic"] = accepted.occurrenceStatus.str.startswith("2", na=False)
    accepted["species"] = accepted.name
    by_id = accepted.set_index("taxonID")[["species", "group", "exotic"]]
    accepted["order_"] = (accepted.taxonRank != "species").astype(int)
    synonyms = taxa[taxa.taxonomicStatus.isin(["synonym", "misspelled name", "basionym"])]
    synonyms = synonyms.dropna(subset=["name"]).join(by_id, on="acceptedNameUsageId", how="inner")
    # A synonym that points to two species cannot be resolved by name alone.
    synonyms = synonyms[synonyms.groupby("name").species.transform("nunique") == 1]
    columns = ["name", "species", "group", "exotic"]
    names = pd.concat([accepted.sort_values("order_")[columns], synonyms[columns]])
    names = names.drop_duplicates("name")
    main = accepted.sort_values("order_").drop_duplicates("name").set_index("name")
    return names.assign(dutch=names.species.map(main.dutch)).reset_index(drop=True)


def cell_text(cell: ET.Element) -> str:
    return re.sub(r"\s+", " ", "".join(cell.itertext())).strip()


def read_decree(xml: bytes, table: int) -> list[tuple[str, str, str]]:
    """Return (cell, cell, category) for every species row. Column order differs per decree."""
    rows, category = [], None
    for row in list(ET.fromstring(xml).iter("table"))[table].iter("row"):
        cells = [c for c in map(cell_text, row.iter("entry")) if c]
        if len(cells) == 1 and cells[0].lower() in CATEGORIES:
            category = CATEGORIES[cells[0].lower()]
        elif len(cells) == 2 and category:
            rows.append((cells[0], cells[1], category))
        elif len(cells) == 1 and binomial(cells[0]):  # a species without a Dutch name
            rows.append((cells[0], cells[0], category))
        elif cells and category:
            raise ValueError(f"unexpected Red List row: {cells}")
    return rows


def plain(name: object) -> str:
    """Dutch name without case, accents of style, spaces or hyphens, for comparison."""
    return re.sub(r"[^a-zà-ÿ]", "", name.lower()) if isinstance(name, str) else ""


def match_species(
    listed: str, dutch: str, known: dict[str, str], dutch_names: dict[str, str]
) -> tuple[str | None, str]:
    """Find the accepted species for a Red List entry, and say how it was found.

    A synonym or subspecies can be much rarer than the species it now belongs to, so those only
    count when the Dutch name in the decree is also the Dutch name of the species.
    """
    if listed in SAME_TAXON:
        return SAME_TAXON[listed], "by hand"
    name = binomial(listed)
    species = known.get(name)
    if species and species == name and not re.search(r"ssp\.|subsp\.|var\.", listed):
        return species, "name"
    same = [sp for sp, common in dutch_names.items() if common == plain(dutch)]
    if species in same:
        return species, "dutch name"
    if species is None and len(same) == 1:
        return same[0], "dutch name"
    return None, "unclear" if species else "unknown"


def red_list(folder: Path, names: pd.DataFrame) -> pd.DataFrame:
    """Official categories by accepted species."""
    known = names.set_index("name").species.to_dict()
    main = names.dropna(subset=["dutch"]).drop_duplicates("species")
    dutch_names = dict(zip(main.species, main.dutch.map(plain), strict=True))
    found = []
    for group, (decree, table) in DECREES.items():
        rows = read_decree((folder / f"{decree}.xml").read_bytes(), table)
        hits = [sum(binomial(r[i]) in known for r in rows) for i in (0, 1)]
        science = int(hits[1] > hits[0])
        for row in rows:
            listed, dutch = row[science], row[1 - science]
            species, how = match_species(listed, dutch, known, dutch_names)
            found.append((group, decree, listed, dutch, species, how, row[2]))
    columns = ["group", "decree", "listed", "dutch", "species", "matched_by", "red_list"]
    return pd.DataFrame(found, columns=columns)


def shield(names: pd.DataFrame, listed: pd.DataFrame) -> pd.DataFrame:
    """Mark species whose locations the NDFF shields in open data.

    "record": never point to a single find. "map": the NDFF shows every record at 10 km or not at
    all, which is coarser than the squares here, so the species also stays off the map.
    A subspecies shields its whole species from links, because the archive name may not tell them
    apart. It does not take the whole species off the map.
    """
    known = names.set_index("name").species
    listed = listed.assign(name=listed.wetenschappelijke_naam.map(binomial)).dropna(subset="name")
    coarse = (listed.kwetsbare_data == "Alle records") & listed.publieksgrid.isin(
        ["10", "verborgen"]
    )
    off_map = listed.name[coarse & (listed.name == listed.wetenschappelijke_naam)]
    # Names the register lacks are kept, or their records would slip through.
    new = pd.DataFrame({"name": sorted(set(listed.name) - set(known.index))})
    names = pd.concat([names, new.assign(species=new.name, exotic=False)], ignore_index=True)
    names["shielded"] = None
    for level, found in (("record", listed.name), ("map", off_map)):
        names.loc[names.species.isin({known.get(n, n) for n in found}), "shielded"] = level
    return names


def main(folder: Path, out: Path) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    for file, url in SOURCES.items():
        if not (folder / file).exists():
            with urllib.request.urlopen(url, timeout=120) as response:
                (folder / file).write_bytes(response.read())
    names = read_register(folder / "nsr.zip")
    red = red_list(folder, names)
    red.to_csv(folder / "red_list_matches.csv", index=False)
    worst = (
        red.dropna(subset=["species"])
        .assign(rank=lambda d: d.red_list.map(SEVERITY.index))
        .sort_values("rank", ascending=False)
        .drop_duplicates("species")
        .set_index("species")
    )
    with zipfile.ZipFile(folder / "griis.zip") as z:
        profile, taxon = (
            csv.DictReader(io.TextIOWrapper(z.open(n), "utf-8"), delimiter="\t")
            for n in ("speciesprofile.txt", "taxon.txt")
        )
        invasive = {r["id"] for r in profile if r["isInvasive"] == "invasive"}
        alien = {binomial(r["scientificName"]) for r in taxon if r["id"] in invasive}
    known = names.set_index("name").species
    alien = {known.get(n, n) for n in alien if n}
    names["red_list"] = names.species.map(worst.red_list)
    names["red_decree"] = names.species.map(worst.decree)
    names["invasive"] = names.species.isin(alien)
    # The register files lichens under fungi, so the lichen decree decides.
    names.loc[names.red_decree == DECREES["lichens"][0], "group"] = "lichens"
    listed = pd.read_csv(folder / "lks.csv", dtype=str)
    shield(names, listed).to_parquet(out)


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
