"""Does the Dutch rule, unchanged, find later renames in a country it was never tuned on?"""

import json
import subprocess
import sys
from functools import partial
from pathlib import Path

import duckdb
import pandas as pd
import pyarrow as pa
import pyarrow.compute as pc

from what_to_check import compare, snapshot
from what_to_check.backtest import order_test, score, summarise, write_past
from what_to_check.ingest import OCCURRENCE, stream_csv
from what_to_check.status import connect

# Too few records are out of season abroad to judge that rule apart.
RULES = ("listed", "far_2")
# First month of each copy.
SNAPSHOTS = {"past": "2023-10-01", "recent": "2025-10-01"}


def of_country(country: str, batch: pa.RecordBatch) -> pa.RecordBatch:
    here = batch.filter(pc.equal(batch["country"], country))
    return here.drop_columns(["country", "observer"])


def collect(country: str, archive: Path, folder: Path) -> None:
    (folder / "obs").mkdir(parents=True, exist_ok=True)
    unzip = subprocess.Popen(
        ["unzip", "-p", str(archive), "Occurrence.txt"], stdout=subprocess.PIPE
    )
    out = folder / "obs/occurrence.parquet"
    stream_csv(unzip.stdout, OCCURRENCE, out, partial(of_country, country))
    if unzip.wait():
        raise SystemExit("could not read the archive")
    # The test takes photos from the snapshots, so the archive's list of them stays empty.
    duckdb.sql(f"""
        COPY (SELECT 0::BIGINT AS id, 0::BIGINT AS photos, false AS open_photo WHERE false)
        TO '{folder / "obs/media.parquet"}'""")
    for name, month in SNAPSHOTS.items():
        snapshot.main(month, folder / f"{name}.parquet", country)


def test(folder: Path, taxa: Path, seen: set[str]) -> dict:
    db = connect(folder / "obs", taxa)
    # Other sources were gathered for the Netherlands only.
    db.execute("CREATE TEMP TABLE elsewhere (species VARCHAR, x INT, y INT)")
    result = {"records": db.sql("SELECT count(*) FROM records").fetchall()[0][0]}
    for name in SNAPSHOTS:
        old, changes = folder / f"{name}.parquet", folder / f"changes_{name}.parquet"
        compare.main(old, folder / "obs/occurrence.parquet", taxa, changes)
        write_past(db, folder, name, changes=changes.stem)
        table = score(db)
        result[name] = summarise(table, RULES) | {
            "judged": summarise(table[table.expert], RULES),
            "unseen": summarise(table[~table.species.isin(seen)], RULES),
            "order": order_test(db),
        }
    return result


def main(country: str, archive: Path, data: Path) -> None:
    folder = data / country.lower()
    collect(country, archive, folder)
    dutch = pd.read_parquet(data / "changes.parquet")
    result = test(folder, data / "taxa.parquet", set(dutch[dutch.corrected].was))
    (data / "abroad.json").write_text(json.dumps(result))
    print(json.dumps(result, indent=1))


if __name__ == "__main__":
    main(sys.argv[1], Path(sys.argv[2]), Path(sys.argv[3]))
