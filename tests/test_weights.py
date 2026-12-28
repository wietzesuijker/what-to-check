import numpy as np

from what_to_check.weights import fit


def test_the_fit_finds_the_weights_that_made_the_mistakes():
    rng = np.random.default_rng(1)
    a, b = rng.normal(size=(2, 50_000))
    wrong = rng.random(50_000) < 1 / (1 + np.exp(2 + a - 0.5 * b))
    assert np.allclose(fit([a, b], wrong), [-1, 0.5], atol=0.06)
