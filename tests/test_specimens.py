import zipfile

import pytest

from what_to_check.specimens import PHOTO, names_place_nearby, read, read_gazetteer

PLACES = {"Echt": [(5.87, 51.11)], "Sint Odiliënberg": [(5.99, 51.14)], "Leek": [(6.37, 53.16)]}


LABEL = "Europe; Netherlands; Limburg; heide bij Sint Odiliënberg."


def item(
    unit="L.1",
    year="1833-06-01T00:00:00+0000",
    names=(("arnica montana", False),),
    label=LABEL,
    **other,
):
    return {
        "item": {
            "unitID": unit,
            "license": "CC0 1.0",
            "objectPublic": True,
            "gatheringEvent": {
                "dateTimeBegin": year,
                "localityText": label,
                "siteCoordinates": [{"longitudeDecimal": 5.95, "latitudeDecimal": 51.12}],
            },
            "identifications": [
                {"scientificName": {"scientificNameGroup": name}, "preferred": preferred}
                for name, preferred in names
            ],
            "associatedMultiMediaUris": [{"accessUri": PHOTO.format(unit)}],
        }
        | other
    }


def answer(*items):
    return {"totalSize": len(items), "resultSet": list(items)}


def test_only_dated_open_specimens_with_a_photo_and_the_same_name_stay():
    kept = item("L.1")
    reply = answer(
        kept,
        item("L.2", year=None),
        item("L.3", license="CC BY-NC 4.0"),
        item("L.4", objectPublic=False),
        item("L.5", associatedMultiMediaUris=[]),
        item("L.6", names=(("arnica montana", False), ("inula helenium", True))),
        item("L.7", label="Europe; Netherlands; Leek"),
        item("L.8", label=None),
        item("L.9", notes="Kwekerij bij Echt"),
        item("L.10", label=f"{LABEL} Kruidentuin"),
        item("L.11", label=f"{LABEL} In tuin, uit zaad"),
        item("L.4261797"),
    )
    assert read(reply, "Arnica montana", "Arnica montana", PLACES) == [
        ("Arnica montana", "L.1", 1833, 119, 1022)
    ]


def test_no_specimens_and_too_many():
    assert read({"totalSize": 0}, "Arnica montana", "arnica montana", PLACES) == []
    with pytest.raises(ValueError, match="do not fit"):
        read(answer(item()) | {"totalSize": 2}, "Arnica montana", "arnica montana", PLACES)


@pytest.mark.parametrize(
    ("label", "near"),
    [
        ("Europe; Netherlands; Limburg; heide bij Sint Odiliënberg.", True),
        ("Europe; Netherlands; Echt, langs het spoor", True),  # often without a province
        ("Echt", True),
        ("Europe; Netherlands; Drenthe; Leek", False),  # another part of the country
        ("Europe; Netherlands; Limburg", False),
        ("Europe; Netherlands; Limburg; echt een heide", False),
        ("", False),
    ],
)
def test_the_label_must_name_a_place_near_the_coordinates(label, near):
    assert names_place_nearby(label, 5.95, 51.12, PLACES) == near


def test_the_gazetteer_skips_buildings_provinces_and_short_names(tmp_path):
    def row(name, others, kind, code):
        return "\t".join(["1", name, name, others, "51.1", "5.9", kind, code])

    rows = [
        row("Echt", "Ech,Echt-Susteren", "P", "PPL"),
        row("Hotel Echt", "", "S", "HTL"),
        row("Limburg", "", "A", "ADM1"),
    ]
    with zipfile.ZipFile(tmp_path / "NL.zip", "w") as z:
        z.writestr("NL.txt", "\n".join(rows))
    assert read_gazetteer(tmp_path / "NL.zip") == {
        "Echt": [(5.9, 51.1)],
        "Echt-Susteren": [(5.9, 51.1)],
    }
