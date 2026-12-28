"""Puts names that were already approved in the order to check them, with the help of a newer model.

Input is a CSV with one row per approved photo and at least these columns: name (as approved), newer
(the name a newer model gives the same photo) and newer_sure (how sure that model is, from 0 to 1).
Names are compared as text, so use one list of names for both models. The output is the same table:
first the photos where the two names differ, most confident newer name on top, and then the rest,
least confident on top. How well this order finds mistakes was tested in second_look.py.
Run as: python -m what_to_check.rank names.csv > order.csv
"""

from __future__ import annotations

import sys
import warnings

import numpy as np
import pandas as pd

NEEDED = ["name", "newer", "newer_sure"]


def disagreements_first(name, newer, newer_sure) -> np.ndarray:
    """Row numbers, the first photo to check on top."""
    differs = np.asarray(name) != np.asarray(newer)
    sure = np.asarray(newer_sure, dtype=float)
    return np.lexsort((np.where(differs, -sure, sure), ~differs))


def rank(file) -> pd.DataFrame:
    try:
        with warnings.catch_warnings():
            # pandas only warns when it drops a field that has no column
            warnings.simplefilter("error", pd.errors.ParserWarning)
            rows = pd.read_csv(file, dtype=str, keep_default_na=False, index_col=False)
    except pd.errors.EmptyDataError:
        raise SystemExit("The file is empty.") from None
    except OSError as error:
        raise SystemExit(f"Cannot open the file: {error}") from None
    except (UnicodeDecodeError, pd.errors.ParserError, pd.errors.ParserWarning) as error:
        raise SystemExit(f"Cannot read this as a CSV in UTF-8: {error}") from None
    if missing := [column for column in NEEDED if column not in rows]:
        raise SystemExit(
            f"Missing columns: {', '.join(missing)}. Use these exact names, with commas in between."
        )
    names = rows[["name", "newer"]].apply(lambda column: column.str.strip())
    sure = pd.to_numeric(rows.newer_sure, errors="coerce")
    bad = ~sure.between(0, 1) | (names == "").any(axis=1)
    if bad.any():
        raise SystemExit(
            f"Row {bad.idxmax() + 1} below the header lacks a name or a newer_sure from 0 to 1."
        )
    return rows.iloc[disagreements_first(names.name, names.newer, sure)]


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    rank(sys.argv[1]).to_csv(sys.stdout, index=False)
