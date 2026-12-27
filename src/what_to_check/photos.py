"""List the photo numbers and licences of the records on the site. No photo is downloaded.

Run as: python -m what_to_check.photos data/raw/obs.zip data/candidates.parquet \
    data/audit.parquet data/photos.parquet
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path
from typing import BinaryIO

import duckdb
import pandas as pd
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.csv as pcsv

PHOTO_URL = r"^https://observation\.org/photos/(?P<photo>\d+)\.\w+$"
LICENCE = r"creativecommons\.org/(?:licenses|publicdomain)/(?P<licence>[a-z-]+)/"


def photo_rows(source: BinaryIO, wanted: pa.Array, column: str = "coreid") -> pd.DataFrame:
    """Record, photo number and licence code of the photos with a wanted record or address."""
    reader = pcsv.open_csv(
        source,
        read_options=pcsv.ReadOptions(block_size=1 << 25),
        parse_options=pcsv.ParseOptions(newlines_in_values=True),
        convert_options=pcsv.ConvertOptions(
            include_columns=["coreid", "type", "accessURI", "rights"],
            column_types={"coreid": pa.int64()},
        ),
    )
    batches = [batch.filter(pc.is_in(batch[column], wanted)) for batch in reader]
    rows = pa.Table.from_batches(batches, reader.schema).to_pandas()
    rows = rows[rows.type == "StillImage"]
    rows["photo"] = rows.accessURI.str.extract(PHOTO_URL).photo
    rows["licence"] = rows.rights.str.extract(LICENCE).licence
    # Without a known address and a Creative Commons licence a photo is not shown.
    rows = rows.dropna(subset=["photo", "licence"]).astype({"photo": "int64"})
    return rows.rename(columns={"coreid": "id"})[["id", "photo", "licence"]].sort_values(
        ["id", "photo"], ignore_index=True
    )


def archive_photos(archive: Path, wanted: pa.Array, column: str = "coreid") -> pd.DataFrame:
    """The same from the photo table inside the zipped archive."""
    with subprocess.Popen(
        ["unzip", "-p", str(archive), "Multimedia.txt"], stdout=subprocess.PIPE
    ) as unzip:
        found = photo_rows(unzip.stdout, wanted, column)
    if unzip.returncode:
        raise SystemExit(f"unzip failed with code {unzip.returncode}")
    return found


if __name__ == "__main__":
    archive, candidates, audit, out = map(Path, sys.argv[1:5])
    ids = duckdb.sql(f"""
        SELECT id FROM '{candidates}' WHERE far OR off_season OR gap UNION SELECT id FROM '{audit}'
    """).df()
    found = archive_photos(archive, pa.array(ids.id, pa.int64()))
    found.to_parquet(out, index=False)
    print(len(found), "photos of", found.id.nunique(), "records")
