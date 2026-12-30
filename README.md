# Wat eerst nakijken? (what-to-check)

**English** | [Nederlands](README.nl.md)

[![Map of the Netherlands in small squares. The darker a square, the more species are known there only from automatic approvals.](site/preview.png)](https://wietzesuijker.github.io/what-to-check/?lang=en)

**[Open the site in English](https://wietzesuijker.github.io/what-to-check/?lang=en)** or **[in het Nederlands](https://wietzesuijker.github.io/what-to-check/)**

In the Netherlands, people share the plants and animals they see on Waarneming.nl. The public archive holds 111 million approved Dutch records. About 7 in 10 were approved automatically, without an expert. This site helps experts choose which to check first.

## An example

Imagine someone photographs a hoverfly, and the record is approved automatically. The nearest place where an expert has confirmed that species is 10 kilometres away.

It may be a look-alike, or a good find. An expert can often tell from the photo.

The site lists photos like this one, from an unusual place or time of year.

## What you can do there

- **You can name moths, hoverflies or another species group.** Open [To check](https://wietzesuijker.github.io/what-to-check/?lang=en#nakijken) (Nakijken). Pick your group and compare each photo with an expert-approved one. If a name is wrong, validators (approved experts) can change it on Waarneming.nl.
- **You want to help measure how often automatic approval is right.** Open [Sample](https://wietzesuijker.github.io/what-to-check/?lang=en#steekproef) (Steekproef). You judge 20 photos at a time and send in your answers as a file, with a free GitHub account. They count if you know the group well.
- **You are curious about your area.** Open [Map](https://wietzesuijker.github.io/what-to-check/?lang=en#kaart) (Kaart). It shows where a species is known only from automatic approvals.
- **You want to know how it works.** Open [Method](https://wietzesuijker.github.io/what-to-check/?lang=en#methode) (Methode).

## Good to know

- **Listed does not mean wrong.** It means worth checking.
- **How many automatic approvals are wrong is not known.** The sample is there to measure it.
- **The list misses most known mix-ups.** Records that later got another species name had looked unusual 2.8 times as often as others of the same species. But where more than 70% of a species' photo records are approved automatically, only 2 of 190 renamed records had.
- **Some finds are missing on purpose.** Species whose locations are kept secret are left out. So are 728 random finds, to test in 2028 whether listed finds get checked more often.
- **An outside service may estimate where you are** from your internet address. Do Not Track turns this off.
- **This is an independent project.** Naturalis and Observation.org, which runs Waarneming.nl, did not make or endorse it.

Questions? [Open an issue](https://github.com/wietzesuijker/what-to-check/issues).

## Using these records from GBIF?

These records are also in GBIF, a worldwide database. A simple download there does not say how a record was approved. This [table](results/approval_by_species.csv) counts it for 26,381 species.

<details>
<summary>How to use the table, and its limits</summary>

A simple download from GBIF and its [monthly copy of all records](https://registry.opendata.aws/gbif/) do not say how a record was approved. For those files, [results/approval_by_species.csv](results/approval_by_species.csv) gives the counts per species, for the Dutch records in the Observation.org archive of 22 December 2026. Every record in that archive is approved, by an expert or automatically. Keep only the Dutch Observation.org records of your GBIF file and join on the column `species`:

```python
import pandas as pd

table = pd.read_csv(
    "https://raw.githubusercontent.com/wietzesuijker/what-to-check/main/results/approval_by_species.csv"
)
gbif = pd.read_csv("occurrence.csv", sep="\t", quoting=3)  # a simple download from GBIF
observation_org = "8a863029-f435-446a-821e-275f4f641165"
dutch = gbif[(gbif.datasetKey == observation_org) & (gbif.countryCode == "NL")]
joined = dutch.merge(table, on="species", how="left")
print(joined.expert.notna().mean())  # share of the records that found a row
```

Expect about 1 in 10 records to find no row, mostly because vulnerable species are left out. That includes common birds such as the buzzard.

| Column | Meaning |
| --- | --- |
| `species` | Name on GBIF, as of October 2025. A name in the archive that GBIF did not clearly put under one species is kept as it is |
| `other_archive_names` | Other names in the archive counted in this row, separated by `; `. Search here if a name finds no row |
| `dutch_name`, `group` | Dutch name, and species group on the site |
| `expert`, `automatic` | Records approved by an expert, and automatically |
| `share_automatic` | `automatic` as a share of both, from 0 to 1 |
| `expert_photo`, `automatic_photo`, `share_automatic_photo` | The same for records with a photo. The share is empty if there are none |

- **It holds no error rate.** A high share does not mean many mistakes. It means that an expert approved only a small share of the records.
- **The counts are for a species, not for a record.** To know it per record, choose Darwin Core Archive when you download from GBIF (a free account is needed) and look up the `gbifID` in `occurrence.txt`. The column `identificationVerificationStatus` holds `Approved | Automated`, `Approved | Expert` or `Approved | Expert | Evidence`. This table counts the last two together.
- **They cover all Dutch records of all years.** Your own selection can have another share.
- **A species that is missing** is often on the [NDFF list of vulnerable species](https://lks.ndff.nl/versions/1.2.0/). Those are left out, with names that GBIF puts or has put under them, species that GBIF puts one of them under, and species with the same Dutch name, apart from two that are not vulnerable. If it is not on that list, search `other_archive_names`.
- **Some records cannot find a row.** GBIF gives about 2 in 100 Dutch Observation.org records no species. Records named only to a genus or a species group are not counted here, but GBIF gives some of them a species, such as the common dandelion. Subspecies count with their species here. GBIF treats a few as a species of their own, such as the hooded crow, and those records find no row.

</details>

## Which approved names to check first?

Say software named 19,330 photos, and 150 names are wrong. Let newer software name them too. Start where the two disagree, then take the names the newer one is least sure of. In a test, checking 193 photos this way found 59 of the 150 mistakes. Picking 193 at random finds about 1. The script is [rank.py](src/what_to_check/rank.py).

<details>
<summary>The test, and how to try it on your own names</summary>

When a newer photo model comes out, let it look again at the photos that were already approved. Check first the ones where it gives another name, then the ones it is least sure of. This was tested with two public AI models, BioCLIP 2 and the newer BioCLIP 2.5, on Dutch iNaturalist photos. Names the older model was at least 90% sure of stood in for approved names. There were 19,330, and 150 were wrong. An expert who checks only 1% of them finds:

| What to check first | Mistakes found, of 150 |
| --- | --- |
| Photos picked at random | about 1 |
| Names the older model was least sure of | 5 |
| Names the newer model is least sure of | 32 |
| **Photos where the two models disagree, then the newer model's doubt** | **59** |

The two models make 102 of these mistakes together, so those never show up as a difference. This says nothing yet about the model of Observation.org, and the list on the site does not use it. [More about this test](https://wietzesuijker.github.io/what-to-check/#methode?nieuwer-model), also on what to do without a newer model.

To try it on your own names, make a CSV with the columns `name`, `newer` and `newer_sure` (from 0 to 1) and run:

```sh
uv run python -m what_to_check.rank names.csv > order.csv
```

The names both models gave are in [results/photo_names.parquet](results/photo_names.parquet), so the table can be counted again without the photos:

```sh
uv run python -m what_to_check.second_look recount results/photo_names.parquet
```

</details>

## Does the list point at the right records?

Only partly, see [Good to know](#good-to-know).

<details>
<summary>The three tests, and what they cannot show</summary>

**Names that changed later.** Records that later got another species name had stood out 2.8 times as often as other records of the same species. Bulk name changes are not counted. Experts may also look harder at unusual places, which would explain part of this. On German records the same rules gave a weaker result, 2.0 times as often. Part of that link comes from differences between regions, and within one region it is weaker still. The list still misses most known mix-ups. The more often a species is approved automatically, the smaller the share it finds. In species whose photo records are mostly approved automatically, only 69 of 777 renamed records had stood out. Above 70% automatic it is 2 of 190, so the list finds almost none of the known mix-ups there. That is too few hits to say whether standing out goes with a later rename. Yet 53% of the unusual records on the list belong to those species. A new name nearly always comes with an expert's approval. So this does not show how many mistakes remain among automatic approvals.

**A test with photo recognition.** BioCLIP 2.5 is a public AI model that names the species in a photo. It was shown 60,000 Dutch iNaturalist photos taken after its release. Sometimes it was almost certain of a name. If the species was unusual for that place, about 1 in 10 of those names were mistakes. Otherwise it was fewer than 1 in 100. Much of that gap is because the model was less sure of the unusual ones, and because rare species are harder. The place still adds a little to what the model's own confidence tells you. It misses most mistakes, because those are in places that look normal.

**Does the list help experts?** That is being tested. A random 728 finds are kept off the list, to compare in 2028 with those that are on it. The rules were fixed beforehand and are in [trial.py](src/what_to_check/trial.py).

The [method page](https://wietzesuijker.github.io/what-to-check/#methode) explains each test and what it cannot show.

</details>

## Run it yourself

Install [Python](https://www.python.org/downloads/). On this page, choose Code, then Download ZIP. Unpack it and open a terminal in that folder. The data is included. On Windows, type `py` instead of `python3`.

```sh
python3 -m http.server --directory site
```

Then open http://localhost:8000. To run the tests, install [uv](https://docs.astral.sh/uv/) and use `uv run pytest`.

<details>
<summary>Rebuild all data from the archive</summary>

Needs uv, `unzip`, about 40 GB of free disk and preferably 16 GB of memory. The archive is read as a stream and never unpacked to disk.

The site uses the archive of 22 December 2026. Its SHA-256 is `7d61febd0b6282da60b32acfcd7debf461875fdd53e4c59379cfb18227bf6b6c`. A newer archive gives other numbers, and so do newer versions of the species lists, GBIF and the museum data. With the same inputs, `git diff --stat site/data` prints nothing after the last build.

```sh
# Download the archive (7.6 GB) from https://doi.org/10.15468/5nilie to data/raw/obs.zip first.
uv run python -m what_to_check.ingest data/raw/obs.zip data/obs
uv run python -m what_to_check.lists data/lists data/taxa.parquet
# Older snapshots of the archive on GBIF. They show which species got a newer name, so that the newer name keeps the protection, Dutch name and Red List status of the older one.
for year in 2022 2023 2025; do uv run python -m what_to_check.snapshot $year-10-01 data/snapshot$year.parquet; done
uv run python -m what_to_check.renamed data
uv run python -m what_to_check.status data/obs data/taxa.parquet data/cells.parquet
uv run python -m what_to_check.risk data/obs data/taxa.parquet data/cells.parquet data/candidates.parquet
uv run python -m what_to_check.elsewhere 2026-12-01 data/elsewhere.parquet
# Photographed Naturalis specimens of the species on the list. Needs https://download.geonames.org/export/dump/NL.zip in data/lists.
uv run python -m what_to_check.specimens data
uv run python -m what_to_check.audit data/candidates.parquet data/audit.parquet
# Once only. The site needs data/trial.parquet, and the draw must not change.
uv run python -m what_to_check.trial start data
uv run python -m what_to_check.photos data/raw/obs.zip data/candidates.parquet data/audit.parquet data/photos.parquet
uv run python -m what_to_check.references data/raw/obs.zip data

# Which records got another name after each snapshot, and whether the rules pointed at them.
# Which names that only GBIF uses belong to which species in the archive.
uv run python -m what_to_check.names data
uv run python -m what_to_check.compare data/snapshot2023.parquet data/obs/occurrence.parquet data/taxa.parquet data/changes.parquet
uv run python -m what_to_check.compare data/snapshot2022.parquet data/snapshot2023.parquet data/taxa.parquet data/changes2022to2023.parquet
uv run python -m what_to_check.compare data/snapshot2022.parquet data/obs/occurrence.parquet data/taxa.parquet data/changes2022.parquet
uv run python -m what_to_check.compare data/snapshot2025.parquet data/obs/occurrence.parquet data/taxa.parquet data/changes2025.parquet
uv run python -m what_to_check.backtest data
# How many mix-ups the list would catch, simulated with the name pairs of real renames.
uv run python -m what_to_check.swaps data
# The same test on German records.
uv run python -m what_to_check.abroad DE data/raw/obs.zip data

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

# How many species fall a rarity class without automatic approvals, over ten years and over single years.
uv run python -m what_to_check.rarity data

# How 2015-2025 trends in season onset and length change without automatic approvals.
uv run python -m what_to_check.phenology data

# Whether the rules find wrong names from a photo model, on Dutch iNaturalist photos. The guess steps are slow without a GPU. GBIF changes over time, so a new collect gives slightly other numbers.
for step in collect known fetch; do uv run python -m what_to_check.photo_test $step data; done
uv run --group photo python -m what_to_check.photo_test guess data
for step in again fetch2; do uv run python -m what_to_check.photo_test $step data; done
uv run --group photo python -m what_to_check.photo_test guess2 data
uv run python -m what_to_check.photo_test result data

# Whether a newer photo model shows which names to check first. Run after the photo test above.
uv run python -m what_to_check.second_look fetch data
for step in older altered newer; do uv run --group photo python -m what_to_check.second_look $step data; done
uv run python -m what_to_check.second_look result data
# Shows how the fixed weights in both photo orders were fitted.
uv run python -m what_to_check.weights data

uv run python -m what_to_check.build data site/data 2026-12-22

# The table per species for people who use the records from GBIF.
uv run python -m what_to_check.by_species data results/approval_by_species.csv

# The error rate per group, once experts have sent their answers.
uv run python -m what_to_check.score data/audit.parquet answers/*.csv
# The trial: shown finds against those held back, in a later archive.
uv run python -m what_to_check.trial result data/trial.parquet data/obs/occurrence.parquet
```

</details>

## Licences

The code has no licence yet. The data files are under CC BY-NC 4.0, and photos have their own licences.

<details>
<summary>Sources and licences in full</summary>

- **Code**: no licence chosen yet.
- **Data in `site/data`**: adapted from the Observation.org archive of 22 December 2026 ([doi:10.15468/5nilie](https://doi.org/10.15468/5nilie)), under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/).
- **`results/approval_by_species.csv`**: counts from the same archive, with species names from the GBIF Backbone Taxonomy ([doi:10.15468/39omei](https://doi.org/10.15468/39omei), CC BY 4.0) and Dutch names from the Dutch Species Register, under CC BY-NC 4.0.
- **`results/photo_names.parquet`**: species names from iNaturalist through GBIF ([doi:10.15468/ab3s5x](https://doi.org/10.15468/ab3s5x), CC BY-NC 4.0), with the names two photo models gave. Record counts and distances come from the Observation.org archive above. The file is under CC BY-NC 4.0 too. Vulnerable species have a code instead of a name, as a courtesy and not as a secret.
- **Names and places**: Dutch Species Register (Naturalis), GRIIS and [GeoNames](https://www.geonames.org/), all CC BY 4.0. Live Dutch place, address and postcode lookups on `#nakijken` use the Kadaster [PDOK Locatieserver](https://www.pdok.nl/pdok-locatieserver) (CC0). `#nakijken` also asks [GeoJS](https://www.geojs.io/) (with [ipwho.is](https://ipwhois.io/) as fallback) for an approximate location from the visitor's IP address. This happens on opening, without a click, unless a place or province is chosen or Do Not Track or Global Privacy Control is on. With a place or province chosen, it happens only on a click. With Do Not Track or Global Privacy Control on, it does not happen at all, and a click asks the browser for the location of the device. Other GBIF sources are credited on the method page. The [NDFF list of vulnerable species](https://lks.ndff.nl/versions/1.2.0/) is used but not copied here.
- **Photos**: not stored here. They load from observation.org under their own licence, and museum specimens from Naturalis (CC0). `site/data/check.json` holds the number and year of those specimens.
- **Typeface**: Alegreya Sans, SIL Open Font License.

</details>
