import duckdb
import pandas as pd

from what_to_check.names import view_elsewhere, write_names


def test_shared_records_translate_names_that_only_gbif_uses(tmp_path):
    # GBIF's name, our name and the number of records with both.
    shared = [
        ("Lysimachia maritima", "Glaux maritima", 95),
        ("Lysimachia maritima", "Samolus valerandi", 5),
        ("Aglais io", "Vanessa atalanta", 50),  # the register knows this name too
        ("Rara avis", "Aglais io", 19),  # too few records
        ("Mixta alba", "Aglais io", 90),  # split over two of our species
        ("Mixta alba", "Vanessa atalanta", 10),
        ("Nusquam nota", "Aglais io", 50),  # in no other source
    ]
    pairs = pd.DataFrame([(g, s) for g, s, n in shared for _ in range(n)], columns=["gbif", "ours"])
    pairs["id"] = range(len(pairs))
    pairs[["id", "gbif"]].rename(columns={"gbif": "species"}).to_parquet(
        tmp_path / "snapshot2025.parquet"
    )
    pd.DataFrame({"species": [g for g, _, _ in shared[:-1]]}).to_parquet(
        tmp_path / "elsewhere.parquet"
    )
    pd.DataFrame({"name": ["Aglais io", "Vanessa atalanta"]}).to_parquet(tmp_path / "taxa.parquet")
    db = duckdb.connect()
    db.register("records", pairs[["id", "ours"]].rename(columns={"ours": "species"}))
    write_names(db, tmp_path)
    found = duckdb.sql(f"SELECT * FROM '{tmp_path}/names.parquet'").fetchall()
    assert found == [
        ("Aglais io", "Vanessa atalanta", 50),
        ("Lysimachia maritima", "Glaux maritima", 95),
    ]


def test_a_translated_record_also_counts_under_its_own_name(tmp_path):
    pd.DataFrame(
        {"species": ["Jackrogersella multiformis", "Aglais urticae", "Cheilosia morio"]}
    ).to_parquet(tmp_path / "elsewhere.parquet")
    pd.DataFrame(
        {
            "gbif": ["Jackrogersella multiformis", "Cheilosia morio"],
            "species": ["Annulohypoxylon multiforme", "Eristalis horticola"],
        }
    ).to_parquet(tmp_path / "names.parquet")
    pd.DataFrame({"name": ["Aglais urticae", "Cheilosia morio"]}).assign(
        species=lambda d: d.name
    ).to_parquet(tmp_path / "taxa.parquet")
    db = duckdb.connect()
    view_elsewhere(db, tmp_path)
    assert sorted(db.sql("FROM elsewhere").fetchall()) == [
        ("Aglais urticae",),
        ("Annulohypoxylon multiforme",),
        ("Eristalis horticola",),
        ("Jackrogersella multiformis",),
    ]
