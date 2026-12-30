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
            *[(n, "Rhinanthus angustifolius", AUTO) for n in (11, 12, 13)],
            *[(n, "Somateria fischeri", HAND) for n in range(1000, 1300)],
            (14, "Boletus junquilleus", HAND),
            (15, "Humulus lupulus", HAND),
            (16, "Tapinoma nigerrimum-complex", HAND),
            (17, "Anopheles maculipennis-groep", HAND),
            (18, "Aphodius prodromus-gr", HAND),
            (19, "Hyla orientalis", AUTO),
            (20, "Porzana parva", AUTO),
            (21, "Taraxacum rubicundum", HAND),
            (22, "Rallus parvus", AUTO),
            (30, "Troglodytes troglodytes sl", HAND),
            (31, "Troglodytes troglodytes incl. pallidus", HAND),
            (32, "Orbilia sensu lato", HAND),
            (33, "Cixius spec", HAND),
            (34, "Fungus lichenicolous", HAND),
            (35, "Troglodytes troglodytes complex", HAND),
            (36, "Troglodytes troglodytes gr.", HAND),
        ],
        columns=["id", "name", "status"],
    ).assign(family="X", vernacular=None, lon=None, lat=None, year=2025)
    rows.to_parquet(tmp_path / "obs/occurrence.parquet")
    pd.DataFrame({"id": [3, 5], "photos": [1, 2], "open_photo": [False] * 2}).to_parquet(
        tmp_path / "obs/media.parquet"
    )
    wren = "Troglodytes troglodytes"
    extra = ["Nannus troglodytes", wren, "Hyla arborea", "Zapornia parva"]
    pd.DataFrame(
        {
            "name": [
                "Athene noctua",
                "Crex crex",
                "Boletus junquilleus",
                "Humulus lupulus",
                *extra,
            ],
            "species": ["Athene vidalii", "Crex crex", "Boletus junquilleus", "Humulus lupulus"]
            + [*extra[:3], "Zapornia minuta"],
            "group": ["birds", "birds", "fungi", "plants", "old", "birds", "amphibians", "birds"],
            "exotic": [False] * 8,
            "invasive": [False] * 8,
            "red_list": ["VU"] * 8,
            "dutch": ["Steenuil", "Kwartelkoning", "narcisBoleet", "Hop", "Oude naam"]
            + ["Winterkoning", "Boomkikker", "Klein waterhoen"],
            "shielded": [None, "yes", None, None, None, None, "yes", "yes"],
        }
    ).to_parquet(tmp_path / "taxa.parquet")
    (tmp_path / "lists").mkdir()
    pd.DataFrame({"nederlandse_naam": ["Narcisboleet ", "Hop", None]}).to_csv(
        tmp_path / "lists/lks.csv", index=False
    )
    # GBIF files most records of Nannus under Troglodytes, and Ortygometra under a vulnerable name.
    pd.DataFrame(
        {
            "id": [1, 3, 4, 5, 6, 10, 11, 12, 13, 1000, 19, 20, 21],
            "species": ["Athene noctua", wren, wren, wren, "Nannus troglodytes", "Crex crex"]
            + [
                "Rhinanthus minor",
                None,
                None,
                "Puffinus puffinus",
                "Hyla orientalis",
                "Zapornia parva",
                "Taraxacum",
            ],
        }
    ).to_parquet(tmp_path / "snapshot2025.parquet")
    old = {2022: ["Hyla arborea", None], 2023: ["Hyla orientalis", "Zapornia minuta"]}
    for year, (frog, crake) in old.items():
        pd.DataFrame({"id": [19, 9, 22], "species": [frog, "Vetus nomen", crake]}).to_parquet(
            tmp_path / f"snapshot{year}.parquet"
        )
    out = tmp_path / "out.csv"
    by_species.write(status.connect(tmp_path / "obs", tmp_path / "taxa.parquet"), tmp_path, out)
    got = pd.read_csv(out).set_index("species")
    stay = ["Rhinanthus angustifolius", "Somateria fischeri"]
    stay.append("Taraxacum rubicundum")
    assert list(got.index) == ["Athene noctua", "Humulus lupulus", "Novus nomen", *stay, wren]
    assert got.loc[wren, ["dutch_name", "group"]].tolist() == ["Winterkoning", "birds"]
    assert got.loc["Athene noctua", "dutch_name"] == "Steenuil"
    assert got.loc[wren, "other_archive_names"] == "Nannus troglodytes"
    counts = ["expert", "automatic", "share_automatic", "expert_photo", "automatic_photo"]
    assert got.loc[wren, counts].tolist() == [1, 3, 0.75, 1, 1]
    assert pd.isna(got.loc["Novus nomen", "share_automatic_photo"])
