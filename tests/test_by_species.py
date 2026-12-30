import pandas as pd

from what_to_check import by_species, status

HAND, AUTO = "Approved | Expert", "Approved | Automated"


def test_counts_go_to_the_name_on_gbif_and_leave_vulnerable_species_out(tmp_path):
    (tmp_path / "obs").mkdir()
    rows = pd.DataFrame(
        [
            (1, "Athene noctua", HAND),
            (2, "Athene noctua", AUTO),
            (3, "Troglodytes troglodytes", AUTO),
            (4, "Nannus troglodytes", AUTO),
            (5, "Nannus troglodytes hirtensis", HAND),
            (6, "Nannus troglodytes", AUTO),
            (7, "Crex crex", AUTO),
            (8, "Chorthippus biguttulus-group", AUTO),
            (9, "Novus nomen", HAND),
            (10, "Ortygometra crex", AUTO),
        ],
        columns=["id", "name", "status"],
    ).assign(family="X", vernacular=None, lon=None, lat=None, year=2025)
    rows.to_parquet(tmp_path / "obs/occurrence.parquet")
    pd.DataFrame({"id": [3, 5], "photos": [1, 2], "open_photo": [False] * 2}).to_parquet(
        tmp_path / "obs/media.parquet"
    )
    pd.DataFrame(
        {
            "name": ["Athene noctua", "Crex crex"],
            "species": ["Athene vidalii", "Crex crex"],
            "group": ["birds"] * 2,
            "exotic": [False] * 2,
            "invasive": [False] * 2,
            "red_list": ["VU"] * 2,
            "dutch": ["Steenuil", "Kwartelkoning"],
            "shielded": [None, "yes"],
        }
    ).to_parquet(tmp_path / "taxa.parquet")
    # GBIF files most records of Nannus under Troglodytes, and Ortygometra under a vulnerable name.
    wren = "Troglodytes troglodytes"
    pd.DataFrame(
        {
            "id": [1, 3, 4, 5, 6, 10],
            "species": ["Athene noctua", wren, wren, wren, "Nannus troglodytes", "Crex crex"],
        }
    ).to_parquet(tmp_path / "snapshot2025.parquet")
    out = tmp_path / "out.csv"
    by_species.write(status.connect(tmp_path / "obs", tmp_path / "taxa.parquet"), tmp_path, out)
    got = pd.read_csv(out).set_index("species")
    assert list(got.index) == ["Athene noctua", "Novus nomen", wren]
    assert got.loc["Athene noctua", "dutch_name"] == "Steenuil"
    assert got.loc[wren, "other_archive_names"] == "Nannus troglodytes"
    counts = ["expert", "automatic", "share_automatic", "expert_photo", "automatic_photo"]
    assert got.loc[wren, counts].tolist() == [1, 3, 0.75, 1, 1]
    assert pd.isna(got.loc["Novus nomen", "share_automatic_photo"])
