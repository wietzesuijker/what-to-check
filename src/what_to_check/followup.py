"""What became of records that were approved automatically?

The monthly GBIF snapshots leave out the approval status, but files that researchers requested
from GBIF hold it since September 2024. Each record is followed from the first of those files to
the archive. Researchers chose the species, so this is no sample of all automatic approvals. Records
that an expert approved before the first file are not in it, so experts' share is a low estimate.
downloads.txt lists the files: those named in papers of 2024 to 2026 that GBIF links to the
Observation.org archive, from papers with at most 12 files, under 5 GB, with 20 records or more.
Run as: python -m what_to_check.followup collect data/followup
        python -m what_to_check.followup data
"""

from __future__ import annotations

import csv
import io
import json
import sys
import urllib.request
import zipfile
from concurrent.futures import ProcessPoolExecutor
from functools import partial
from pathlib import Path

import duckdb
import pandas as pd

from what_to_check import backtest
from what_to_check.compare import compare
from what_to_check.names import view_elsewhere
from what_to_check.status import AUTOMATIC, EXPERT, connect

DOWNLOADS = Path(__file__).with_name("downloads.txt")
ADDRESS = "https://occurrence-download.gbif.org/occurrence/download/request/{}.zip"
RECORD = "https://observation.org/observation/"
# The files also name observers. Only these columns are kept.
COLUMNS = ("occurrenceID", "identificationVerificationStatus", "scientificName", "countryCode")
# GBIF asks for few requests at a time.
WORKERS = 4
# From this share of its photos on, a species is shown apart from the others.
NEARLY_ALL, MIN_PHOTOS = 0.95, 20


class Remote(io.RawIOBase):
    """A file on the web that zipfile can read in parts, without downloading it whole."""

    def __init__(self, url: str) -> None:
        self.url, self.at = url, 0
        with self.part(0, 0) as answer:
            self.size = int(answer.headers["Content-Range"].split("/")[-1])

    def part(self, start: int, end: int):
        asked = urllib.request.Request(self.url, headers={"Range": f"bytes={start}-{end}"})
        return urllib.request.urlopen(asked, timeout=60)

    def readable(self) -> bool:
        return True

    def seekable(self) -> bool:
        return True

    def tell(self) -> int:
        return self.at

    def seek(self, offset: int, whence: int = 0) -> int:
        self.at = offset + (0, self.at, self.size)[whence]
        return self.at

    def readinto(self, buffer) -> int:
        if self.at >= self.size:
            return 0
        with self.part(self.at, min(self.at + len(buffer), self.size) - 1) as answer:
            data = answer.read()
        buffer[: len(data)] = data
        self.at += len(data)
        return len(data)


def dutch_records(lines, day: str):
    """The Dutch Observation.org records in a GBIF file: day, id, status and name."""
    rows = csv.reader(lines, delimiter="\t", quoting=csv.QUOTE_NONE)
    header = next(rows)
    places = [header.index(column) for column in COLUMNS]
    for row in rows:
        if len(row) != len(header):
            continue
        record, status, name, country = (row[place] for place in places)
        number = record.removeprefix(RECORD).rstrip("/")
        if country == "NL" and record.startswith(RECORD) and number.isdigit() and status:
            yield day, int(number), status, name


def collect_one(out: Path, download: str) -> str:
    key, day = download.split()
    target = out / f"{key}.parquet"
    if not target.exists():
        remote = io.BufferedReader(Remote(ADDRESS.format(key)), 1 << 25)
        with zipfile.ZipFile(remote) as archive, archive.open("verbatim.txt") as file:
            lines = io.TextIOWrapper(file, "utf8", newline="\n")
            rows = list(dutch_records(lines, day))
        table = pd.DataFrame(rows, columns=["day", "id", "status", "name"])
        part = target.with_suffix(".part")
        table.astype({"id": "int64"}).to_parquet(part, index=False)
        part.rename(target)
    return key


def collect(out: Path) -> None:
    out.mkdir(parents=True, exist_ok=True)
    csv.field_size_limit(sys.maxsize)
    downloads = DOWNLOADS.read_text().splitlines()
    with ProcessPoolExecutor(WORKERS) as pool:
        for key in pool.map(partial(collect_one, out), downloads):
            print(key, flush=True)


def follow(data: Path) -> pd.DataFrame:
    """Every record that was automatic in its first file, with what it is in the archive now."""
    db = duckdb.connect()
    db.execute(f"""
        CREATE TABLE followed AS
        WITH first AS (FROM '{data}/followup/*.parquet'
          QUALIFY row_number() OVER (PARTITION BY id ORDER BY day, status) = 1)
        SELECT f.id, f.name AS old, o.name AS new, coalesce(o.expert, false) AS expert, s.photo,
          o.modified
        FROM first f
        LEFT JOIN (SELECT id, name, modified, {EXPERT} AS expert
          FROM '{data}/obs/occurrence.parquet') o USING (id)
        LEFT JOIN '{data}/snapshot2025.parquet' s USING (id)
        WHERE {AUTOMATIC}
    """)
    pairs = db.sql("SELECT old, new, count(*) AS n FROM followed GROUP BY ALL").df()
    db.register("pairs", compare(pairs, pd.read_parquet(data / "taxa.parquet")))
    return db.sql("""
        SELECT id, was AS species, now, expert, coalesce(photo, false) AS photo,
          left(modified::VARCHAR, 10) AS changed,
          change IN ('renamed', 'broader') AS renamed, change = 'removed' AS gone
        FROM followed f JOIN pairs p ON p.old = f.old AND p.new IS NOT DISTINCT FROM f.new
    """).df()


def count(table: pd.DataFrame) -> dict:
    sums = {column: int(table[column].sum()) for column in ("expert", "renamed", "gone")}
    return {"records": len(table), "species": int(table.species.nunique())} | sums


def summarise(table: pd.DataFrame) -> dict:
    """Species with an expert's approval on nearly all photos, and all others together."""
    photos = table[table.photo].groupby("species").expert.agg(["mean", "size"])
    approved = photos[(photos["mean"] >= NEARLY_ALL) & (photos["size"] >= MIN_PHOTOS)].index
    others = table[~table.species.isin(approved)]
    result = {"all": count(table), "others": count(others), "approved": {}}
    result["others_photo"] = count(others[others.photo])
    for species in approved:
        part = table[table.photo & (table.species == species)]
        names = part[part.renamed].now.value_counts()
        result["approved"][species] = count(part) | {"names": list(names.items())}
        busiest = part[part.expert].changed.value_counts().head(5)
        result["approved"][species]["five_days"] = int(busiest.sum())
    return result


def main(data: Path) -> None:
    table = follow(data)
    result = summarise(table)
    files = f"read_parquet('{data}/followup/*.parquet', filename = true)"
    found = duckdb.sql(f"SELECT count(DISTINCT filename) FROM {files} WHERE {AUTOMATIC}")
    result["with_records"] = found.fetchall()[0][0]
    result["files"] = len(list((data / "followup").glob("*.parquet")))
    # Would the list have pointed at the renamed ones, on what was known in October 2025?
    db = connect(data / "obs", data / "taxa.parquet")
    view_elsewhere(db, data)
    changes = {"changes": "changes2025", "corrected": backtest.WITH_BATCHES}
    backtest.write_past(db, data, "snapshot2025", **changes)
    scored = backtest.score(db).set_index("id").listed
    for species, found in result["approved"].items():
        renamed = table[table.photo & table.renamed & (table.species == species)].id
        listed = scored.reindex(renamed).dropna()
        found["tested"], found["listed"] = len(listed), int(listed.sum())
    (data / "followup.json").write_text(json.dumps(result))
    print(json.dumps(result, indent=1))


if __name__ == "__main__":
    if sys.argv[1] == "collect":
        collect(Path(sys.argv[2]))
    else:
        main(Path(sys.argv[1]))
