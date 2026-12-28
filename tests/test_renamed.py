import pandas as pd

from what_to_check.renamed import shield_renamed


def test_the_shield_follows_a_species_to_its_newer_name():
    taxa = pd.DataFrame(
        [
            ("Accipiter gentilis", "Accipiter gentilis", "birds", "record"),
            ("Ixobrychus minutus", "Ixobrychus minutus", "birds", "map"),
            ("Russula adusta", "Russula adusta", "fungi", "record"),
            ("Russula nigricans", "Russula nigricans", "fungi", None),
            ("Cortinarius rufo-olivaceus", "Cortinarius rufo-olivaceus", None, "record"),
            ("Cortinarius rufoolivaceus", "Cortinarius rufoolivaceus", "fungi", None),
        ],
        columns=["name", "species", "group", "shielded"],
    )
    links = pd.DataFrame(
        [
            ("Astur gentilis", "Accipiter gentilis", 90),
            ("Astur gentilis gentilis", "Accipiter gentilis", 5),
            ("Botaurus minutus", "Ixobrychus minutus", 40),
            ("Buteo buteo", "Accipiter gentilis", 1),
            ("Buteo buteo", "Buteo buteo", 99),
            ("Russula nigricans", "Russula adusta", 50),
            ("Cortinarius rufoolivaceus", "Cortinarius rufo-olivaceus", 1),
        ],
        columns=["now", "old", "n"],
    )
    got = shield_renamed(taxa, links)
    level = got.set_index("name").shielded
    assert level["Astur gentilis"] == "record"
    assert level["Botaurus minutus"] == "map"
    assert level["Cortinarius rufoolivaceus"] == "record"
    assert pd.isna(level["Russula nigricans"])
    assert "Buteo buteo" not in level.index
    assert got.name.is_unique
    pd.testing.assert_frame_equal(shield_renamed(got, links), got, check_dtype=False)
