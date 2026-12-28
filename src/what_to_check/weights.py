"""Fit the fixed weights of the two photo orders again, on the photos they were first fitted on.

The weights in photo_test.py come from the first sample and were frozen before the second was named.
Those in second_look.py come from the first two samples. WEIGHTS was frozen before the third was
combined with place, WITHOUT_DISTANCE was added afterwards. This prints the fit beside the frozen
values and changes nothing. The two differ, because the fit now counts names that GBIF files under
another species as mistakes and the frozen weights do not.
Run as: python -m what_to_check.weights data, after all steps of photo_test and second_look.
"""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.optimize import minimize
from scipy.special import expit

from what_to_check import photo_test, second_look


def fit(terms: list, wrong) -> np.ndarray:
    """Logistic regression of a mistake on the terms, without the intercept in the answer."""
    x, y = np.column_stack([np.ones(len(wrong)), *terms]), np.asarray(wrong, float)
    return minimize(
        lambda b: (np.logaddexp(0, x @ b) - y * (x @ b)).sum(),
        np.zeros(x.shape[1]),
        jac=lambda b: x.T @ (expit(x @ b) - y),
    ).x[1:]


if __name__ == "__main__":
    data = Path(sys.argv[1])
    roots = [data / "photo_test", data / "photo_test_2"]
    first = photo_test.load(roots[0])
    both = pd.concat([second_look.load(root) for root in roots], ignore_index=True)
    both = both[both.sure >= second_look.APPROVED]
    wrong = both.given != both.truth
    copies, away, known = second_look.terms(both)
    print(f"{len(first)} photos, {first.wrong.sum()} mistakes")
    print("confidence, distance", fit(photo_test.terms(first), first.wrong), photo_test.WEIGHTS)
    print(f"{len(both)} approved names, {wrong.sum()} mistakes")
    print("copies, distance, records", fit([copies, away, known], wrong), second_look.WEIGHTS)
    print("copies, records", fit([copies, known], wrong), second_look.WITHOUT_DISTANCE[::2])
