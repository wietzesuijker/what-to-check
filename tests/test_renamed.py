import pandas as pd

from what_to_check.renamed import pass_on


def test_the_shield_follows_a_species_to_its_newer_name():
    taxa = pd.DataFrame(
        [
            ("Accipiter gentilis", "Accipiter gentilis", "birds", "record"),
            ("Ixobrychus minutus", "Ixobrychus minutus", "birds", "map"),
            ("Russula adusta", "Russula adusta", "fungi", "record"),
            ("Russula nigricans", "Russula nigricans", "fungi", None),
            ("Boletus erythropus", "Boletus erythropus", "fungi", None),
            ("Neoboletus erythropus", "Neoboletus erythropus", "fungi", "record"),
            ("Cortinarius rufo-olivaceus", "Cortinarius rufo-olivaceus", None, "record"),
            ("Cortinarius rufoolivaceus", "Cortinarius rufoolivaceus", "fungi", None),
        ],
        columns=["name", "species", "group", "shielded"],
    ).assign(exotic=False, dutch=None, red_list=None, red_decree=None, invasive=False)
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
    got = pass_on(taxa, links)
    level = got.set_index("name").shielded
    assert level["Astur gentilis"] == "record"
    assert level["Botaurus minutus"] == "map"
    assert level["Cortinarius rufoolivaceus"] == "record"
    assert level["Boletus erythropus"] == "record"
    assert pd.isna(level["Russula nigricans"])
    assert "Buteo buteo" not in level.index
    assert got.name.is_unique
    pd.testing.assert_frame_equal(pass_on(got, links), got, check_dtype=False)


def test_a_species_that_moved_whole_keeps_its_dutch_name_and_status():
    taxa = pd.DataFrame(
        [
            ("Emberiza schoeniclus", "Emberiza schoeniclus", "birds", False, "Rietgors"),
            ("Mustela vison", "Neogale vison", "mammals", True, "Amerikaanse nerts"),
            ("Euphrasia stricta", "Euphrasia stricta", "plants", False, "Stijve ogentroost"),
            ("Pluvialis apricaria", "Pluvialis apricaria", "birds", False, "Goudplevier"),
        ],
        columns=["name", "species", "group", "exotic", "dutch"],
    ).assign(red_list=[None, None, "NT", "RE"], red_decree=None, shielded=None)
    taxa["invasive"] = [False, True, False, False]
    links = pd.DataFrame(
        [
            ("Schoeniclus schoeniclus", "Emberiza schoeniclus", 100),
            ("Neovison vison", "Mustela vison", 100),
            ("Euphrasia alpina", "Euphrasia stricta", 100),
            ("Euphrasia stricta", "Euphrasia stricta", 900),
            ("Charadrius apricarius", "Pluvialis apricaria", 5),
        ],
        columns=["now", "old", "n"],
    )
    got = pass_on(taxa, links)
    rows = got.set_index("name")
    assert rows.dutch["Schoeniclus schoeniclus"] == "Rietgors"
    assert rows.species["Schoeniclus schoeniclus"] == "Schoeniclus schoeniclus"
    assert rows.invasive["Neovison vison"] and rows.exotic["Neovison vison"]
    # A split-off part, and a link that rests on a few records, get nothing.
    assert not {"Euphrasia alpina", "Charadrius apricarius"} & set(rows.index)
    pd.testing.assert_frame_equal(pass_on(got, links), got, check_dtype=False)
