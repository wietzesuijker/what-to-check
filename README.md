# Wat eerst nakijken? (what-to-check)

A Dutch website that shows where our knowledge of species rests only on automatic approval, and which records deserve a second look by an expert. It uses the public [Observation.org](https://observation.org) archive on GBIF. In Dutch, with an English version.

The site is independent. It is not made or endorsed by Naturalis or Observation.org.

## What it shows

- **Kaart**: for each species and map square, whether an expert approved at least one record.
- **Nakijken**: automatically approved records with a photo, far from or out of season with everything experts approved. Each card shows where and when experts did approve the species, and whether another source has it nearby.
- **Steekproef**: a random and high-risk sample per group. Experts can judge it, and the answers give an error rate with its uncertainty.
- **Methode**: definitions, sources and limits.

Unusual does not mean incorrect. The rules behind the list have not been tested against known errors yet, and no error rate is shown until experts have judged the sample.

## Rebuild it

Needs [uv](https://docs.astral.sh/uv/) and `unzip`. The archive is read as a stream and never unpacked to disk.

```sh
uv sync
uv run pytest

# Download the archive (7.6 GB) from https://doi.org/10.15468/5nilie to data/raw/obs.zip first.
uv run python -m what_to_check.ingest data/raw/obs.zip data/obs
uv run python -m what_to_check.lists data/lists data/taxa.parquet
uv run python -m what_to_check.status data/obs data/taxa.parquet data/cells.parquet
uv run python -m what_to_check.risk data/obs data/taxa.parquet data/cells.parquet data/candidates.parquet
uv run python -m what_to_check.elsewhere 2026-12-01 data/elsewhere.parquet
uv run python -m what_to_check.audit data/candidates.parquet data/audit.parquet
uv run python -m what_to_check.photos data/raw/obs.zip data/candidates.parquet data/audit.parquet data/photos.parquet
uv run python -m what_to_check.build data site/data 2026-12-22

python3 -m http.server --directory site
```

## Licences

No licence has been chosen for the code yet. The files in `site/data` are adapted from the Observation.org archive of 22 December 2026 ([doi:10.15468/5nilie](https://doi.org/10.15468/5nilie)) and stay under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). Species names and origin come from the Dutch Species Register (Naturalis, CC BY 4.0) and GRIIS (CC BY 4.0). Photos are not stored here. They load from observation.org under their own licence. The typeface is Alegreya Sans (SIL Open Font License, in `site/fonts`).
