"""Dutch places for the search on the map, from GeoNames (CC BY 4.0)."""

from __future__ import annotations

import csv
import io
import zipfile
from math import floor
from pathlib import Path

PROVINCES = {
    "01": "Drenthe",
    "02": "Friesland",
    "03": "Gelderland",
    "04": "Groningen",
    "05": "Limburg",
    "06": "Noord-Brabant",
    "07": "Noord-Holland",
    "09": "Utrecht",
    "10": "Zeeland",
    "11": "Zuid-Holland",
    "15": "Overijssel",
    "16": "Flevoland",
}
DUTCH = {"The Hague": "Den Haag"}
# Names people search for that GeoNames has under another place.
ALSO = {
    "'s-Hertogenbosch": "Den Bosch",
    "Den Burg": "Texel",
    "West-Terschelling": "Terschelling",
    "Oost-Vlieland": "Vlieland",
    "Hollum": "Ameland",
}


def read_places(archive: Path, species: set[str]) -> list[list]:
    """Name and square, largest place first.

    A place that shares its name with a larger place or a species carries its province.
    """
    with zipfile.ZipFile(archive) as z, z.open(archive.with_suffix(".txt").name) as file:
        rows = [
            (-int(r[14]), DUTCH.get(r[1], r[1]), PROVINCES[r[10]], float(r[5]), float(r[4]))
            for r in csv.reader(
                io.TextIOWrapper(file, "utf-8"), delimiter="\t", quoting=csv.QUOTE_NONE
            )
            if r[8] == "NL"
        ]
    found = {}
    for _, name, province, lon, lat in sorted(rows):
        taken = name in found or name.lower() in species
        label = f"{name} ({province})" if taken else name
        for shown in (label, ALSO.get(name)):
            if shown:
                found.setdefault(shown, [shown, floor(lon * 20), floor(lat * 20)])
    return list(found.values())
