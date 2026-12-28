import pandas as pd

from what_to_check.difficulty import count


def test_hard_species_are_compared_with_easy_ones_as_rarely_recorded():
    common = [(f"common {i}", 1, 900, 0, 100) for i in range(25)]
    rare = [(f"rare {i}", 2, 0, 0, 10) for i in range(25)]
    hard = [("hard common", 4, 0, 3, 1000), ("hard rare", 4, 0, 0, 10)]
    scarce = [("scarce", 3, 5000, 0, 0)]
    names = ["species", "code", "photo", "no_photo", "expert"]
    result = count(pd.DataFrame(common + rare + hard + scarce, columns=names))
    assert result == {
        "species": 2,
        "photo": 0,
        "no_photo": 3,
        "expert": 1010,
        "species_with": 0,
        "alike": [1, 1, 1],
    }
