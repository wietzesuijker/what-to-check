import zipfile

from what_to_check.places import read_places


def row(name, lon, lat, province, people, country="NL"):
    cells = [""] * 19
    cells[1], cells[4], cells[5], cells[8] = name, str(lat), str(lon), country
    cells[10], cells[14] = province, str(people)
    return "\t".join(cells)


def test_the_largest_place_keeps_the_plain_name_unless_a_species_has_it(tmp_path):
    rows = [
        row("Rijswijk", 5.03, 51.8, "03", 1862),
        row("Rijswijk", 4.33, 52.04, "11", 47299),
        row("Rijswijk", 4.95, 51.79, "03", 500),
        row("The Hague", 4.3, 52.08, "11", 474292),
        row("Hulst", 4.05, 51.28, "10", 10900),
        row("Den Burg", 4.8, 53.05, "07", 6000),
        row("Gent", 3.72, 51.05, "08", 231493, "BE"),
    ]
    with zipfile.ZipFile(tmp_path / "cities500.zip", "w") as z:
        z.writestr("cities500.txt", "\n".join(rows))
    assert read_places(tmp_path / "cities500.zip", {"hulst"}) == [
        ["Den Haag", 86, 1041],
        ["Rijswijk", 86, 1040],
        ["Hulst (Zeeland)", 81, 1025],
        ["Den Burg", 96, 1061],
        ["Texel", 96, 1061],
        ["Rijswijk (Gelderland)", 100, 1036],
    ]
