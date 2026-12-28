"""List Naturalis' photographed specimens of the species on the checklist. No photo is downloaded.

Asks the museum's open Netherlands Biodiversity API one name at a time and leaves collectors out.
Some coordinates contradict the label, so the label must name a place near them. The places are from
GeoNames (CC BY 4.0), https://download.geonames.org/export/dump/NL.zip in data/lists.
Run as: python -m what_to_check.specimens data
"""

from __future__ import annotations

import csv
import io
import json
import math
import re
import sys
import time
import urllib.parse
import urllib.request
import zipfile
from collections import defaultdict
from pathlib import Path

import duckdb
import pandas as pd

from what_to_check.places import PROVINCES

API = "https://api.biodiversitydata.nl/v2/specimen/query"
PHOTO = "https://medialib.naturalis.nl/file/id/{}/format/large"
NAME = "identifications.scientificName.scientificNameGroup"
PLACE = "gatheringEvent.siteCoordinates"
# West, south, east and north of the European Netherlands.
BOX = (3.2, 50.7, 7.3, 53.7)
MOST = 10_000
PAUSE = 1.0
RETRIES = 5
NEAR_KM = 10
REGIONS = {"Europe", "Netherlands", *PROVINCES.values()}
WORD = re.compile(r"[^\W_]+(?:[-'’][^\W_]+)*")
# The museum also keeps plants from nurseries and gardens.
GROWN = re.compile(
    r"cultivated|cult\.|kwekerij|gekweekt|aangeplant|kruidentuin|hortus|\btuin\b|uit zaad"
    r"|begraafplaats",
    re.IGNORECASE,
)
# Read by hand: the first three labels name another place than the coordinates, the last a cemetery.
MISPLACED = {"L.4261797", "L.3379627", "L.4236057", "L.2071233"}
COLUMNS = ["species", "unit", "year", "x", "y"]


def question(name: str) -> dict:
    west, south, east, north = BOX
    return {
        "conditions": [
            {"field": NAME, "operator": "EQUALS", "value": name.lower()},
            {"field": f"{PLACE}.longitudeDecimal", "operator": "BETWEEN", "value": [west, east]},
            {"field": f"{PLACE}.latitudeDecimal", "operator": "BETWEEN", "value": [south, north]},
        ],
        "fields": [
            "unitID",
            "license",
            "objectPublic",
            "gatheringEvent.dateTimeBegin",
            "gatheringEvent.localityText",
            "notes",
            PLACE,
            "associatedMultiMediaUris",
            NAME,
            "identifications.preferred",
        ],
        "size": MOST,
    }


def ask(name: str) -> dict:
    url = f"{API}?{urllib.parse.urlencode({'_querySpec': json.dumps(question(name))})}"
    for attempt in range(RETRIES):
        try:
            with urllib.request.urlopen(url, timeout=120) as reply:
                return json.load(reply)
        except OSError:
            if attempt == RETRIES - 1:
                raise
            time.sleep(5 * 2**attempt)
    raise AssertionError("unreachable")


def still_named(item: dict, name: str) -> bool:
    """Whether the museum itself still uses this name for the specimen."""
    found = item["identifications"]
    current = [i for i in found if i.get("preferred")] or found
    return all(i["scientificName"].get("scientificNameGroup") == name.lower() for i in current)


def read_gazetteer(archive: Path) -> dict[str, list[tuple[float, float]]]:
    """Longitudes and latitudes of the Dutch places, waters and nature areas of each name."""
    places = defaultdict(list)
    with zipfile.ZipFile(archive) as z, z.open("NL.txt") as file:
        for r in csv.reader(
            io.TextIOWrapper(file, "utf-8"), delimiter="\t", quoting=csv.QUOTE_NONE
        ):
            # Not buildings, and not the provinces or the country: those say too little.
            if r[6] == "S" or r[7] in ("ADM1", "PCLI"):
                continue
            for name in {r[1], *r[3].split(",")}:
                if len(name) > 3:
                    places[" ".join(WORD.findall(name))].append((float(r[5]), float(r[4])))
    return places


def names_place_nearby(label: str, lon: float, lat: float, places: dict) -> bool:
    words = WORD.findall(" ".join(part for part in label.split("; ") if part not in REGIONS))
    return any(
        math.hypot((east - lon) * 68.2, (north - lat) * 111.2) <= NEAR_KM
        for start in range(len(words))
        for end in range(start + 1, min(start + 5, len(words)) + 1)
        for east, north in places.get(" ".join(words[start:end]), ())
    )


def read(reply: dict, species: str, name: str, places: dict) -> list[tuple]:
    """Species, specimen, year and square of the dated CC0 wild specimens with a photo."""
    if reply["totalSize"] > len(reply.get("resultSet", [])):
        raise ValueError(f"{name}: {reply['totalSize']} specimens do not fit in one answer")
    rows = []
    for item in (hit["item"] for hit in reply.get("resultSet", [])):
        unit, event = item["unitID"], item["gatheringEvent"]
        site, label = event["siteCoordinates"][0], event.get("localityText") or ""
        lon, lat = site["longitudeDecimal"], site["latitudeDecimal"]
        photos = [photo["accessUri"] for photo in item.get("associatedMultiMediaUris", [])]
        if not (
            unit not in MISPLACED
            and item.get("objectPublic")
            and item.get("license") == "CC0 1.0"
            and event.get("dateTimeBegin")
            and PHOTO.format(unit) in photos
            and still_named(item, name)
            and not GROWN.search(f"{label} {item.get('notes') or ''}")
            and names_place_nearby(label, lon, lat, places)
        ):
            continue
        square = (math.floor(degrees * 20 + 1e-6) for degrees in (lon, lat))
        rows.append((species, unit, int(event["dateTimeBegin"][:4]), *square))
    return rows


def main(data: Path) -> None:
    names = duckdb.sql(f"""
        SELECT DISTINCT species, lower(name) AS name FROM '{data}/taxa.parquet'
        WHERE shielded IS NULL AND name LIKE '% %' AND species IN (
          SELECT species FROM '{data}/candidates.parquet' WHERE far OR off_season OR gap)
        ORDER BY ALL
    """).fetchall()
    places = read_gazetteer(data / "lists/NL.zip")
    rows = []
    for species, name in names:
        rows += read(ask(name), species, name, places)
        time.sleep(PAUSE)
    found = pd.DataFrame(rows, columns=COLUMNS).drop_duplicates(["species", "unit"])
    found.to_parquet(data / "specimens.parquet", index=False)
    print(f"{len(names)} names, {len(found)} specimens of {found.species.nunique()} species")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
