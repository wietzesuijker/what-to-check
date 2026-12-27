import pandas as pd
import pytest

from what_to_check.lists import binomial, match_species, read_decree, shield

KNOWN = {
    "Rosa canina": "Rosa canina",
    "Rosa subcollina": "Rosa canina",
    "Parus ater": "Periparus ater",
    "Upupa epops": "Upupa epops",
    "Agriades optilete": "Agriades optilete",
}
DUTCH = {
    "Rosa canina": "hondsroos",
    "Periparus ater": "zwartemees",
    "Upupa epops": "hop",
    "Humulus lupulus": "hop",
    "Agriades optilete": "veenbesblauwtje",
}


@pytest.mark.parametrize(
    ("name", "expected"),
    [
        ("Parus ater Linnaeus, 1758", "Parus ater"),
        ("Andrena (Melandrena) vaga Panzer", "Andrena vaga"),
        ("Plantago major subsp. major", "Plantago major"),
        ("Salix x fragilis (S. alba x S. euxina)", None),
        ("Rosa subsect. Caninae", None),
        ("Taraxacum officinale s.l. (incl. all sect.)", None),
        ("Quercus", None),
        ("", None),
        (None, None),
    ],
)
def test_binomial(name, expected):
    assert binomial(name) == expected


@pytest.mark.parametrize(
    ("listed", "dutch", "expected"),
    [
        ("Parus ater ssp. ater", "Zwarte mees", "Periparus ater"),
        ("Rosa subcollina", "Schijnheggenroos", None),  # rarer than the species it is merged into
        ("Upupa epops ssp. epops", "Hop", "Upupa epops"),  # hops share this Dutch name
        ("Plebejus optilete", "veenbesblauwtje", "Agriades optilete"),
        ("Strigula phaea", "Strigula phaea", None),
    ],
)
def test_red_list_status_is_not_passed_to_a_wider_species(listed, dutch, expected):
    assert match_species(listed, dutch, KNOWN, DUTCH)[0] == expected


def decree(*rows):
    body = "".join("<row>" + "".join(f"<entry>{c}</entry>" for c in r) + "</row>" for r in rows)
    return f"<x><table>{body}</table></x>".encode()


def test_decree_rows_follow_their_category_heading():
    xml = decree(
        ["Nederlandse naam", "Wetenschappelijke naam"],
        ["Bedreigd", ""],
        ["Hop", "Upupa epops"],
        ["", ""],
        ["Gevoelig"],
        ["Strigula phaea"],
    )
    assert read_decree(xml, 0) == [
        ("Hop", "Upupa epops", "EN"),
        ("Strigula phaea", "Strigula phaea", "NT"),
    ]


def test_unexpected_decree_row_is_an_error():
    with pytest.raises(ValueError, match="unexpected"):
        read_decree(decree(["Bedreigd"], ["Uitgestorven"]), 0)


def test_shielded_species_get_the_strictest_level_that_fits():
    names = pd.DataFrame(
        [("Crex crex", "Crex crex"), ("Rallus crex", "Crex crex"), ("Buteo buteo", "Buteo buteo"),
         ("Lanius collurio", "Lanius collurio"), ("Parus major", "Parus major")],
        columns=["name", "species"],
    ).assign(group="birds", exotic=False)  # fmt: skip
    listed = pd.DataFrame(
        [
            ("Rallus crex", "Alle records", "10"),
            ("Buteo buteo vulpinus", "Alle records", "10"),  # only the subspecies is that coarse
            ("Lanius collurio", "Waarnemingen in het broedseizoen", "10"),
            ("Ophrys holosericea", "Alle records", "verborgen"),  # not in the register
            ("Aconitum", "Alle records", "1"),
        ],
        columns=["wetenschappelijke_naam", "kwetsbare_data", "publieksgrid"],
    )
    got = shield(names, listed).set_index("name").shielded
    assert got.where(got.notna(), None).to_dict() == {
        "Crex crex": "map",
        "Rallus crex": "map",
        "Buteo buteo": "record",
        "Lanius collurio": "record",
        "Parus major": None,
        "Ophrys holosericea": "map",
    }
