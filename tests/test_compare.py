import pandas as pd

from what_to_check.compare import compare


def test_corrections_are_separated_from_taxonomy():
    old = pd.DataFrame(
        {
            "id": range(1, 12),
            "species": ["Aa bb"] * 5 + ["Cc dd"] * 3 + ["Ee ff", "Gg hh", None],
        }
    )
    new = pd.DataFrame(
        {
            "id": [1, 2, 3, 4, 6, 7, 8, 9, 10],
            "name": ["Aa bb", "Aa bb", "Aa bb subsp. bb", "Xx yy"]
            + ["Zz dd"] * 3
            + ["Ee", "Gg nova"],
            "rank": ["species"] * 7 + ["genus", "species"],
        }
    )
    taxa = pd.DataFrame({"name": ["Gg hh", "Gg nova"], "species": ["Gg nova"] * 2})
    got = compare(old, new, taxa).set_index("id").change
    assert got[[1, 2, 3]].eq("same").all()
    assert got[4] == "renamed" and got[5] == "removed"
    assert got[[6, 7, 8]].eq("synonym").all()
    assert got[9] == "broader" and got[10] == "same" and 11 not in got
