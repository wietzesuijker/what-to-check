import pandas as pd

from what_to_check.compare import BATCH, compare


def test_corrections_are_separated_from_taxonomy():
    rows = [
        ("Aa bbbbb", "Aa bbbbb", 100, "same", False),
        ("Aa bbbbb", "Aa bbbbb subsp. bbbbb", 1, "same", False),
        ("Aa bbbbb", "Xx yyyyy", 1, "renamed", True),
        ("Aa bbbbb", "Xx bbbbb", 1, "renamed", False),  # another genus only
        ("Aa bbbbb", "Aa zzzzz", BATCH, "renamed", False),
        ("Aa bbbbb", None, 1, "removed", False),
        ("Cc ddddd", "Zz wwwww", 3, "synonym", False),
        ("Ee fffff", "Ee", 1, "broader", False),
        ("Gg hhhhh", "Gg novus", 1, "same", False),
    ]
    want = pd.DataFrame(rows, columns=["old", "new", "n", "change", "corrected"])
    taxa = pd.DataFrame({"name": ["Gg hhhhh", "Gg novus"], "species": ["Gg novus"] * 2})
    got = compare(want[["old", "new", "n"]], taxa)
    assert got.change.tolist() == want.change.tolist()
    assert got.corrected.tolist() == want.corrected.tolist()
    assert got.new[got.batch].tolist() == ["Aa zzzzz"]
