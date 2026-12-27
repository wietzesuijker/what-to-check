"""Read the October 2023 GBIF moth export and find records that changed since.

The export is a zip inside the AMI dataset zip (Zenodo 11358689), so it is streamed, not unpacked.
Run as: python -m what_to_check.revisions data/raw/ami.zip data/moths2023.parquet
"""

from __future__ import annotations

import struct
import subprocess
import sys
import zipfile
import zlib
from collections.abc import Iterator
from pathlib import Path
from typing import BinaryIO

import pyarrow as pa
import pyarrow.compute as pc

from what_to_check.ingest import stream_csv

EXPORT = "ami_gbif/fine-grained_classification/0019051-231002084531237.zip"
LOCAL_HEADER = b"PK\x03\x04"
DATASET = "8a863029-f435-446a-821e-275f4f641165"
CHUNK = 1 << 20

MOTHS = {
    "occurrenceID": ("occurrence", pa.string()),
    "datasetKey": ("dataset", pa.string()),
    "countryCode": ("country", pa.string()),
    "species": ("species", pa.string()),
    "taxonRank": ("rank", pa.string()),
    "speciesKey": ("species_key", pa.int64()),
    "year": ("year", pa.int16()),
}


def dutch_moths(batch: pa.RecordBatch) -> pa.RecordBatch:
    wanted = pc.and_(pc.equal(batch["dataset"], DATASET), pc.equal(batch["country"], "NL"))
    batch = batch.filter(wanted)
    ids = pc.struct_field(pc.extract_regex(batch["occurrence"], r"(?P<id>\d+)/?$"), "id")
    columns = {"id": ids.cast(pa.int64())}
    return pa.record_batch(
        columns | {c: batch[c] for c in ("species", "rank", "species_key", "year")}
    )


def stream_member(outer: BinaryIO, wanted: str) -> Iterator[bytes]:
    """Yield the contents of one deflated member of a zip that can only be read forwards."""
    buffer = b""

    def fill(size: int) -> None:
        nonlocal buffer
        while len(buffer) < size:
            chunk = outer.read(CHUNK)
            if not chunk:
                raise EOFError(f"{wanted} not found before the end of the archive")
            buffer += chunk

    while True:
        fill(4)
        start = buffer.find(LOCAL_HEADER)
        if start < 0:
            buffer = buffer[-3:]
            fill(4)
            continue
        buffer = buffer[start:]
        fill(30)
        name_len, extra_len = struct.unpack("<HH", buffer[26:30])
        header = 30 + name_len + extra_len
        fill(header)
        name, method = buffer[30 : 30 + name_len].decode(), struct.unpack("<H", buffer[8:10])[0]
        buffer = buffer[header:]
        if method != 8:
            continue
        inflate = zlib.decompressobj(-15)
        while not inflate.eof:
            if not buffer:
                fill(1)
            data = inflate.decompress(buffer)
            buffer = inflate.unused_data
            if name == wanted and data:
                yield data
        if name == wanted:
            return


def main(archive: Path, out: Path) -> None:
    code = [sys.executable, "-m", "what_to_check.revisions", "--convert", str(out)]
    with zipfile.ZipFile(archive) as z, z.open(EXPORT) as outer:
        with subprocess.Popen(code, stdin=subprocess.PIPE) as convert:
            for data in stream_member(outer, "occurrence.txt"):
                convert.stdin.write(data)
    if convert.returncode:
        raise SystemExit("could not convert the 2023 export")


if __name__ == "__main__":
    if sys.argv[1] == "--convert":
        stream_csv(sys.stdin.buffer, MOTHS, Path(sys.argv[2]), dutch_moths, "\t", False)
    else:
        main(Path(sys.argv[1]), Path(sys.argv[2]))
