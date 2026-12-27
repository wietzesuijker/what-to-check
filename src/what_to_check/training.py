"""How many labels of a public AI training set were approved only automatically?

Open-Insect lists the photo address of every image. The archive gives each photo's record and
who approved it, as it stands in the archive's version, not when the training set was made.
Run as: python -m what_to_check.training data/raw/obs.zip data/raw/open-insect data
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import duckdb
import pandas as pd
import pyarrow as pa

from what_to_check.photos import archive_photos
from what_to_check.status import AUTOMATIC

SPLITS = ("train_id", "val_id", "test_id")
OBSERVATION_ORG = "8a863029-f435-446a-821e-275f4f641165"
MIN_IMAGES = 20


def listed_images(folder: Path) -> pd.DataFrame:
    """Every Observation.org image in the training set: its split, address and class."""
    parts = " UNION ALL ".join(
        f"""SELECT '{split}' AS split, identifier AS address, speciesKey AS class
        FROM read_csv('{folder / split}.csv') WHERE datasetKey = '{OBSERVATION_ORG}'"""
        for split in SPLITS
    )
    return duckdb.sql(parts).df()


def summarise(images: pd.DataFrame, photos: pd.DataFrame, occurrence: Path) -> dict:
    """Count images of Dutch records per split, year and class, and the automatic ones."""
    images = images.assign(photo=images.address.str.extract(r"photos/(\d+)\.").astype("Int64"))
    db = duckdb.connect()
    db.register("images", images.drop_duplicates(["split", "address"]))
    db.register("photos", photos.drop_duplicates("photo"))
    db.execute(f"""
        CREATE TABLE labels AS SELECT split, class, id, year, {AUTOMATIC} AS automatic
        FROM images JOIN photos USING (photo) JOIN '{occurrence}' USING (id)
    """)
    count = "count(*), count(*) FILTER (automatic)"
    ((species, median, half),) = db.execute(
        """SELECT count(*), median(share), count(*) FILTER (share >= 0.5) FROM (
            SELECT avg(automatic::INT) AS share FROM labels WHERE split = 'train_id'
            GROUP BY class HAVING count(*) >= ?)""",
        [MIN_IMAGES],
    ).fetchall()
    return {
        "listed": len(images),
        "splits": db.sql(f"SELECT split, {count} FROM labels GROUP BY 1 ORDER BY 1").fetchall(),
        "years": db.sql(f"""SELECT year, {count} FROM labels WHERE split = 'train_id'
            AND year >= 2018 GROUP BY 1 ORDER BY 1""").fetchall(),
        "species": [species, median, half],
    }


if __name__ == "__main__":
    archive, folder, data = map(Path, sys.argv[1:4])
    images = listed_images(folder)
    photos = archive_photos(archive, pa.array(images.address.unique(), pa.string()), "accessURI")
    result = summarise(images, photos, data / "obs" / "occurrence.parquet")
    (data / "training.json").write_text(json.dumps(result))
    print(json.dumps(result, indent=1))
