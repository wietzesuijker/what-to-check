# Wat eerst nakijken? (what-to-check)

A Dutch website that shows where no expert has approved any record of a species on Waarneming.nl, and which automatically approved records deserve a second look. It uses the public [Observation.org](https://observation.org) archive on GBIF. In Dutch, with an English version.

The site is independent. It is not made or endorsed by Naturalis or Observation.org.

## What it shows

- **Kaart**: for each species and map square, whether an expert approved at least one record.
- **Nakijken**: automatically approved records with a photo, where no expert approved the species in the same map square or the eight around it, or at that time of year. A second list holds Red List species that have a photo but no expert approval in their square. Each card shows where and when experts did approve the species, and whether another source has it nearby.
- **Steekproef**: a sample of records with a photo in the groups with enough unusual records, partly random and partly unusual. People state how well they know the group. Only answers from validators and people who know it well count towards the error rate.
- **Methode**: definitions, sources and limits.

Species on the NDFF [Lijst Kwetsbare Soorten](https://lks.ndff.nl/versions/1.2.0/), whose locations are shielded in Dutch open data, are left out of the map, the list and the sample. Only totals for the whole country include them.

Unusual does not mean incorrect. Records that got another species name after October 2023 met the rules 2.8 times as often as other records of the same species (95% interval 2.5 to 3.1, 4,330 records of 1,710 species), judged only against records that were in the archive at that time. That leaves out name changes made 20 times or more. Among those 2,929 records alone, 2.2% met a rule, against 1.7% of the others, which is no clear difference. The list may not find mix-ups between common species that look alike and grow in the same place. Part of the difference can be experts looking harder at unusual places. No error rate is shown until experts have judged the sample.

The same idea was tested on a public photo model, BioCLIP 2.5, with 30,000 Dutch iNaturalist photos taken after its release. Of the names it was at least 99% sure of, 11.0% were mistakes where the place was unusual for the species, against 0.7% of the others. A second sample of 30,000 photos, with its bar fixed beforehand, gave 9.7% against 0.7%. Much of that gap is lower confidence: at about equal confidence, a comparison chosen afterwards, such a name was a mistake 4.7 times as often (95% interval 3.1 to 6.8). If experts look at 5% of the photos, ordering them by confidence and distance finds 58.6% of the mistakes, against 55.6% by confidence alone. The rule on its own misses most mistakes. The method page gives the tests and their limits.

Whether the list helps is being measured. Of the 3,718 ordinary finds on it (a species in a square, not on a Red List, not invasive, not in the sample), a random 728 are held back from the site. The first archive that Observation.org itself publishes with a file date in 2028 decides. The list helps if a larger share of the finds shown than of those held back was settled, with the whole 95% interval of the difference above zero. Settled means that an expert approved a record of the find or that a record left the archive, as rejected ones do. Only the records that stood out on 22 December 2026 count. Without such an archive by 1 July 2028, or if a record of the trial has a status there other than `Approved | Automated` or one starting with `Approved | Expert`, the trial ends undecided. The site is built from the frozen start file, so a new archive changes nothing in the draw. The rule and the comparison are in [trial.py](src/what_to_check/trial.py). The SHA-256 of the frozen start file is `3e06ae55f1c8f5d1d52852206959f58fca88097b1e501ef283f355d793be076f`.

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
# Once only. The site needs data/trial.parquet, and the draw must not change.
uv run python -m what_to_check.trial start data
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

# Whether photo finds far from earlier years are less often marked as approved automatically.
uv run python -m what_to_check.caution data

# Where a species rested on automatic approvals without a photo, how often a first photo brought an expert.
uv run python -m what_to_check.revisit data

# Whether the rules find wrong names from a photo model, on Dutch iNaturalist photos. The guess steps need a Mac with Apple silicon. GBIF changes over time, so a new collect gives slightly other numbers.
for step in collect known fetch; do uv run python -m what_to_check.photo_test $step data; done
uv run --with torch --with open_clip_torch python -m what_to_check.photo_test guess data
for step in again fetch2; do uv run python -m what_to_check.photo_test $step data; done
uv run --with torch --with open_clip_torch python -m what_to_check.photo_test guess2 data
uv run python -m what_to_check.photo_test result data

uv run python -m what_to_check.build data site/data 2026-12-22

# The error rate per group, once experts have sent their answers.
uv run python -m what_to_check.score data/audit.parquet answers/*.csv
# The trial: shown finds against those held back, in a later archive.
uv run python -m what_to_check.trial result data/trial.parquet data/obs/occurrence.parquet

python3 -m http.server --directory site
```

## Licences

No licence has been chosen for the code yet. The files in `site/data` are adapted from the Observation.org archive of 22 December 2026 ([doi:10.15468/5nilie](https://doi.org/10.15468/5nilie)) and stay under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). Species names and origin come from the Dutch Species Register (Naturalis, CC BY 4.0) and GRIIS (CC BY 4.0), place names for the search from [GeoNames](https://www.geonames.org/) (CC BY 4.0). The NDFF list of vulnerable species is read when the data is built and is not copied here. The other GBIF sources are credited in `site/data/sources.json` and on the method page. Photos are not stored here. They load from observation.org under their own licence. The typeface is Alegreya Sans (SIL Open Font License, in `site/fonts`).
