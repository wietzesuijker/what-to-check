"""Pick openly licensed, expert-approved reference photos matched by species, life stage and season.

No photo is downloaded. Photo numbers and licences are streamed from the local Observation.org
archive (Multimedia.txt) only for the selected reference records. Vulnerable species on the NDFF
list are excluded, and no coordinates or observer names are stored.
Run as: python -m what_to_check.references data/raw/obs.zip data
"""

from __future__ import annotations

import sys
from pathlib import Path

import duckdb
import pandas as pd
import pyarrow as pa

from what_to_check.photos import archive_photos
from what_to_check.status import connect


def select_reference_records(db: duckdb.DuckDBPyConnection, listed: pd.DataFrame) -> pd.DataFrame:
    """Choose the newest openly licensed expert-approved photo record per (species, stage, quarter).

    Also includes fallbacks per (species, stage), (species, quarter) and (species) so every listed
    record matches the closest available life stage and season.
    """
    db.register("listed_species", listed[["species"]].drop_duplicates())
    return db.sql("""
        WITH exp AS (
          SELECT r.species, coalesce(nullif(r.life_stage, 'unknown'), '') AS stage,
                 (r.day_start - 1) // 92 AS quarter,
                 r.id, r.year, r.day_start AS day
          FROM records r
          JOIN media m USING (id)
          SEMI JOIN listed_species l USING (species)
          WHERE r.expert AND m.photos > 0 AND m.open_photo
            AND r.day_start = r.day_end AND r.shielded IS NULL
        ),
        picked AS (
          SELECT species, stage, quarter, arg_max(id, (year, id)) AS id FROM exp GROUP BY 1, 2, 3
          UNION ALL
          SELECT species, stage, -1 AS quarter, arg_max(id, (year, id)) AS id FROM exp GROUP BY 1, 2
          UNION ALL
          SELECT species, '' AS stage, quarter, arg_max(id, (year, id)) AS id FROM exp GROUP BY 1, 3
          UNION ALL
          SELECT species, '' AS stage, -1 AS quarter, arg_max(id, (year, id)) AS id
          FROM exp GROUP BY 1
        ),
        meta AS (SELECT DISTINCT id, year, day, stage AS ref_stage FROM exp)
        SELECT DISTINCT p.species, p.stage, p.quarter, p.id, m.year, m.day, m.ref_stage
        FROM picked p JOIN meta m USING (id)
        ORDER BY 1, 2, 3
    """).df()


def attach_photos(selected: pd.DataFrame, photos: pd.DataFrame) -> pd.DataFrame:
    """Attach one non-ND Creative Commons photo per selected reference record."""
    if selected.empty or photos.empty:
        return pd.DataFrame(
            columns=[
                "species",
                "stage",
                "quarter",
                "id",
                "photo",
                "licence",
                "year",
                "day",
                "ref_stage",
            ]
        )
    usable = photos[~photos.licence.str.endswith("-nd", na=True)].copy()
    first = usable.sort_values(["id", "photo"]).drop_duplicates("id")[["id", "photo", "licence"]]
    merged = selected.merge(first, on="id", how="inner")
    return merged[
        ["species", "stage", "quarter", "id", "photo", "licence", "year", "day", "ref_stage"]
    ].sort_values(["species", "stage", "quarter"], ignore_index=True)


def build_references_json(
    refs: pd.DataFrame,
    species_list: list[str],
    stages_list: list[str],
    needed: list[tuple[int, int, int]] | None = None,
) -> dict:
    """Encode references keyed by species index, stage index and seasonal quarter.

    When ``needed`` is given as ``(species_idx, stage_idx, day)`` tuples from ``check.json``,
    prunes ``by`` to only the winning fallback keys actually queried by those records.
    """
    if refs.empty:
        return {"licences": [], "by": {}}
    sp_idx = {name: i for i, name in enumerate(species_list)}
    st_idx = {name: i for i, name in enumerate(stages_list)}
    kept = refs[refs.species.isin(sp_idx)].copy()
    if kept.empty:
        return {"licences": [], "by": {}}
    licences = sorted(kept.licence.unique())
    lic_idx = {name: i for i, name in enumerate(licences)}
    by: dict[str, list[int]] = {}
    for r in kept.itertuples(index=False):
        si = sp_idx[r.species]
        # Skip keys for stages not present in check.json's stage vocabulary.
        if r.stage and r.stage not in st_idx:
            continue
        stage_key = str(st_idx[r.stage]) if r.stage else ""
        ref_stage_i = st_idx.get(r.ref_stage, -1) if r.ref_stage else -1
        if r.stage and r.quarter >= 0:
            key = f"{si},{stage_key},{int(r.quarter)}"
        elif r.stage:
            key = f"{si},{stage_key}"
        elif r.quarter >= 0:
            key = f"{si},,{int(r.quarter)}"
        else:
            key = str(si)
        by[key] = [
            int(r.id),
            int(r.photo),
            lic_idx[r.licence],
            int(r.year),
            int(r.day),
            int(ref_stage_i),
        ]
    if needed is not None:
        used: set[str] = set()
        for si, st_i, day in needed:
            q = (day - 1) // 92
            st_name = stages_list[st_i] if st_i >= 0 else ""
            st_key = str(st_i) if st_i >= 0 and st_name != "unknown" else ""
            candidates = ([f"{si},{st_key},{q}", f"{si},{st_key}"] if st_key else []) + [
                f"{si},,{q}",
                str(si),
            ]
            for key in candidates:
                if key in by:
                    used.add(key)
                    break
        by = {k: by[k] for k in sorted(used)}
    return {"licences": licences, "by": by}


def main(archive: Path, data: Path) -> None:
    db = connect(data / "obs", data / "taxa.parquet")
    db.execute(f"CREATE VIEW media AS SELECT * FROM '{data}/obs/media.parquet'")
    listed = db.sql(f"""
        SELECT DISTINCT species FROM '{data}/candidates.parquet' WHERE far OR off_season OR gap
    """).df()
    selected = select_reference_records(db, listed)
    wanted = pa.array(selected.id.unique(), pa.int64())
    photos = archive_photos(archive, wanted)
    out = attach_photos(selected, photos)
    out.to_parquet(data / "references.parquet", index=False)
    print(
        f"{len(out)} reference mappings across {out.species.nunique()} species "
        f"({out.id.nunique()} records)"
    )


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
