import duckdb
import numpy as np

from what_to_check import rarity


def test_classes_follow_the_limits_of_each_size():
    squares = np.array([0, 1, 9, 10, 50, 125, 250])
    assert rarity.classes(squares, np.full(7, True), 1000).tolist() == [0, 1, 1, 2, 3, 4, 4]
    assert rarity.classes(squares, np.full(7, False), 1000).tolist() == [0, 1, 1, 2, 3, 3, 4]


def test_only_species_that_lose_a_class_count():
    db = duckdb.connect()
    # 100 land squares and one at sea. One species leans on automatic approval, one does not.
    db.execute("""CREATE TABLE records AS
        SELECT * FROM (VALUES ('lean'), ('firm'), ('vulnerable')) s(species),
          (SELECT i AS x, 0 AS y, IF(i < 100, 'Utrecht', NULL) AS province FROM range(101) t(i)),
          (SELECT 'flies' AS "group", 2026 AS year, true AS in_register, false AS exotic)""")
    db.execute("ALTER TABLE records ADD COLUMN shielded VARCHAR")
    db.execute("UPDATE records SET shielded = 'yes' WHERE species = 'vulnerable'")
    db.execute("ALTER TABLE records ADD COLUMN expert BOOLEAN")
    db.execute("UPDATE records SET expert = species <> 'lean' OR x < 4")
    db.execute("ALTER TABLE records ADD COLUMN automatic BOOLEAN")
    db.execute("UPDATE records SET automatic = NOT expert")
    found = rarity.result(db)
    assert found["squares"] == 100
    last = found["windows"][-1]
    assert (last["species"], last["fall"], last["rarest"], last["gone"]) == (2, 1, 0, 0)
