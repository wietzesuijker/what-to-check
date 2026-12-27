# Wat eerst nakijken? (what-to-check)

A Dutch website that shows where no expert has approved any record of a species on Waarneming.nl, and which automatically approved records deserve a second look. It uses the public [Observation.org](https://observation.org) archive on GBIF. In Dutch, with an English version.

The site is independent. It is not made or endorsed by Naturalis or Observation.org.

## What it shows

- **Kaart**: for each species and map square, whether an expert approved at least one record.
- **Nakijken**: automatically approved records with a photo, where no expert approved the species in the same map square or the eight around it, or at that time of year. A second list holds Red List species that have a photo but no expert approval in their square. Each card shows where and when experts did approve the species, and whether another source has it nearby.
- **Steekproef**: a sample of records with a photo in the groups with enough unusual records, partly random and partly unusual. Experts can judge it, and the answers give an error rate with its uncertainty.
- **Methode**: definitions, sources and limits.

Species on the NDFF [Lijst Kwetsbare Soorten](https://lks.ndff.nl/versions/1.2.0/), whose locations are shielded in Dutch open data, are never linked to a single record. Those that list shows only at 10 km, or not at all, are left off the map.

Unusual does not mean incorrect. Records that got another species name after October 2023 met the rules 2.8 times as often as other records of the same species (95% interval 2.5 to 3.1, 4,330 records of 1,710 species), judged only against records that were in the archive at that time. That leaves out name changes made 20 times or more. Among those 2,929 records alone, 2.2% met a rule, against 1.7% of the others, which is no clear difference. The list may not find mix-ups between common species that look alike and grow in the same place. Part of the difference can be experts looking harder at unusual places. No error rate is shown until experts have judged the sample.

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

# Which records got another name after each snapshot, and whether the rules pointed at them.
for year in 2022 2023 2025; do uv run python -m what_to_check.snapshot $year-10-01 data/snapshot$year.parquet; done
uv run python -m what_to_check.compare data/snapshot2023.parquet data/obs/occurrence.parquet data/taxa.parquet data/changes.parquet
uv run python -m what_to_check.compare data/snapshot2022.parquet data/snapshot2023.parquet data/taxa.parquet data/changes2022to2023.parquet
uv run python -m what_to_check.compare data/snapshot2025.parquet data/obs/occurrence.parquet data/taxa.parquet data/changes2025.parquet
uv run python -m what_to_check.backtest data

# What became of records that were automatic in files researchers requested from GBIF.
uv run python -m what_to_check.followup collect data/followup
uv run python -m what_to_check.followup data

# Approval status of the labels in a public training set. Download train_id.csv, val_id.csv and test_id.csv
# of w-europe from https://huggingface.co/datasets/yuyan-chen/open-insect to data/raw/open-insect first.
uv run python -m what_to_check.training data/raw/obs.zip data/raw/open-insect data

uv run python -m what_to_check.build data site/data 2026-12-22

# The error rate per group, once experts have sent their answers.
uv run python -m what_to_check.score data/audit.parquet answers/*.csv

python3 -m http.server --directory site
```

## Licences

No licence has been chosen for the code yet. The files in `site/data` are adapted from the Observation.org archive of 22 December 2026 ([doi:10.15468/5nilie](https://doi.org/10.15468/5nilie)) and stay under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). Species names and origin come from the Dutch Species Register (Naturalis, CC BY 4.0) and GRIIS (CC BY 4.0). The NDFF list of vulnerable species is read when the data is built and is not copied here. The other GBIF sources are credited in `site/data/sources.json` and on the method page. Photos are not stored here. They load from observation.org under their own licence. The typeface is Alegreya Sans (SIL Open Font License, in `site/fonts`).
