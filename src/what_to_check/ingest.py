"""Stream the public Observation.org archive into Parquet without unpacking it to disk.

Run as: python -m what_to_check.ingest data/raw/obs.zip data/obs
"""

from __future__ import annotations

import subprocess
import sys
from collections.abc import Callable
from pathlib import Path
from typing import BinaryIO

import duckdb
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.csv as pcsv
import pyarrow.parquet as pq

BLOCK = 32 << 20

# Archive column: (our name, type).
OCCURRENCE = {
    "id": ("id", pa.int64()),
    "scientificName": ("name", pa.string()),
    "taxonRank": ("rank", pa.string()),
    "kingdom": ("kingdom", pa.string()),
    "family": ("family", pa.string()),
    "vernacularName": ("vernacular", pa.string()),
    "previousIdentifications": ("previous", pa.string()),
    "lifeStage": ("life_stage", pa.string()),
    "decimalLongitude": ("lon", pa.float64()),
    "decimalLatitude": ("lat", pa.float64()),
    "coordinateUncertaintyInMeters": ("uncertainty", pa.float64()),
    "stateProvince": ("province", pa.string()),
    "recordedBy": ("observer", pa.string()),
    "year": ("year", pa.int16()),
    "month": ("month", pa.int8()),
    "startDayOfYear": ("day_start", pa.int16()),
    "endDayOfYear": ("day_end", pa.int16()),
    "identificationVerificationStatus": ("status", pa.string()),
    "dynamicProperties": ("dynamic", pa.string()),
    "occurrenceStatus": ("presence", pa.string()),
    "modified": ("modified", pa.timestamp("ms", tz="UTC")),
    "countryCode": ("country", pa.string()),
}
MEDIA = {
    "coreid": ("id", pa.int64()),
    "type": ("type", pa.string()),
    "rights": ("rights", pa.string()),
}


def stream_csv(
    source: BinaryIO,
    columns: dict[str, tuple[str, pa.DataType]],
    out: Path,
    keep: Callable[[pa.RecordBatch], pa.RecordBatch],
    delimiter: str = ",",
    quote: str | bool = '"',
) -> int:
    """Copy selected columns and rows of a CSV stream to Parquet in constant memory.

    The output only gets its name once it is complete.
    """
    reader = pcsv.open_csv(
        source,
        read_options=pcsv.ReadOptions(block_size=BLOCK),
        parse_options=pcsv.ParseOptions(
            delimiter=delimiter, quote_char=quote, newlines_in_values=bool(quote)
        ),
        convert_options=pcsv.ConvertOptions(
            include_columns=list(columns),
            column_types={k: t for k, (_, t) in columns.items()},
            strings_can_be_null=True,
        ),
    )
    names = [n for n, _ in columns.values()]
    part, rows, writer = out.with_suffix(".part.parquet"), 0, None
    for batch in reader:
        batch = keep(batch.rename_columns(names))
        if writer is None:
            writer = pq.ParquetWriter(part, batch.schema, compression="zstd")
        writer.write_batch(batch)
        rows += batch.num_rows
    if writer:
        writer.close()
    if not rows:
        raise ValueError(f"no rows for {out.name}")
    part.rename(out)
    return rows


def dutch(batch: pa.RecordBatch) -> pa.RecordBatch:
    return batch.filter(pc.equal(batch["country"], "NL")).drop_columns(["country"])


def images(batch: pa.RecordBatch) -> pa.RecordBatch:
    batch = batch.filter(pc.equal(batch["type"], "StillImage"))
    no_derivatives = pc.fill_null(
        pc.match_substring(batch["rights"], "-nd", ignore_case=True), True
    )
    return pa.record_batch({"id": batch["id"], "open_photo": pc.invert(no_derivatives)})


def main(archive: Path, outdir: Path) -> None:
    outdir.mkdir(parents=True, exist_ok=True)
    running = []
    for member, name in (("Occurrence.txt", "occurrence"), ("Multimedia.txt", "images")):
        unzip = subprocess.Popen(["unzip", "-p", str(archive), member], stdout=subprocess.PIPE)
        code = [sys.executable, "-m", "what_to_check.ingest", "--convert", name, str(outdir)]
        running.append((member, unzip, subprocess.Popen(code, stdin=unzip.stdout)))
        unzip.stdout.close()
    codes = [(m, convert.wait(), unzip.wait()) for m, unzip, convert in running]
    if failed := [m for m, *code in codes if any(code)]:
        raise SystemExit(f"failed: {', '.join(failed)}")
    db = duckdb.connect()
    db.execute(f"SET memory_limit = '6GB'; SET temp_directory = '{outdir / 'tmp'}'")
    db.execute(f"""
        COPY (SELECT id, count(*) AS photos, bool_or(open_photo) AS open_photo
              FROM '{outdir}/images.parquet' SEMI JOIN '{outdir}/occurrence.parquet' USING (id)
              GROUP BY id)
        TO '{outdir}/media.parquet' (FORMAT parquet, COMPRESSION zstd)""")


if __name__ == "__main__":
    if sys.argv[1] == "--convert":
        columns, keep = {"occurrence": (OCCURRENCE, dutch), "images": (MEDIA, images)}[sys.argv[2]]
        stream_csv(sys.stdin.buffer, columns, Path(sys.argv[3]) / f"{sys.argv[2]}.parquet", keep)
    else:
        main(Path(sys.argv[1]), Path(sys.argv[2]))
