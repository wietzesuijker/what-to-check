import duckdb
import pandas as pd

from what_to_check import status


def test_counts_by_approver_and_photo(tmp_path):
    rows = pd.DataFrame(
        [
            (1, "Parus ater", 5.05, 52.15, 2020, "Approved | Expert"),
            (2, "Periparus ater subsp. ater", 5.05, 52.15, 2024, "Approved | Automated"),
            (3, "Periparus ater", 5.05, 52.15, 2025, "Approved | Automated"),
            (4, "Novus nomen", 5.10, 52.15, 2025, "Approved | Expert | Evidence"),
            (5, "Salix x fragilis", 5.10, 52.15, 2025, "Approved | Automated"),
            (6, "Periparus ater", None, None, 2025, "Approved | Automated"),
        ],
        columns=["id", "name", "lon", "lat", "year", "status"],
    ).assign(family="Paridae", vernacular=None)
    media = pd.DataFrame({"id": [3], "photos": [2], "open_photo": [False]})
    taxa = pd.DataFrame(
        {
            "name": ["Parus ater", "Periparus ater"],
            "species": ["Periparus ater"] * 2,
            "group": ["birds"] * 2,
            "exotic": [False] * 2,
            "invasive": [False] * 2,
            "red_list": ["VU"] * 2,
            "dutch": ["Zwarte mees"] * 2,
            "shielded": [None] * 2,
        }
    )
    rows.to_parquet(tmp_path / "occurrence.parquet")
    media.to_parquet(tmp_path / "media.parquet")
    taxa.to_parquet(tmp_path / "taxa.parquet")
    db = status.connect(tmp_path, tmp_path / "taxa.parquet")
    status.write_cells(db, tmp_path / "cells.parquet", 2022)
    got = duckdb.sql(f"""SELECT species, "group", x, y, expert, auto_photo, auto_no_photo,
        expert_recent, last_expert_year FROM '{tmp_path}/cells.parquet' ORDER BY species""")
    assert got.fetchall() == [
        ("Novus nomen", "birds", 102, 1043, 1, 0, 0, 1, 2025),
        ("Periparus ater", "birds", 101, 1043, 1, 1, 1, 0, 2020),
    ]
