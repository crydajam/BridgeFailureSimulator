"""Regression tests for cases where the average beam is at or past failure."""
import numpy as np
import pytest

from bridge_risk import BASELINE, exact_normal, importance_factors, importance_sampling


@pytest.mark.parametrize("dist", ["normal", "lognormal"])
def test_importance_factors_defined_when_mean_beam_is_at_the_limit(dist):
    f = importance_factors(BASELINE.with_(sf=1.0, dist=dist))
    assert np.all(np.isfinite(f))
    assert f.sum() == pytest.approx(1)


@pytest.mark.parametrize("sf", [0.3, 0.6, 0.8, 1.0, 1.2])
def test_importance_sampling_when_failure_is_likely(sf):
    beam = BASELINE.with_(sf=sf)
    est = importance_sampling(beam, seed=1)
    assert abs(est.pf - exact_normal(beam)[1]) < 4 * est.se
    assert 0 <= est.lo <= est.pf <= est.hi <= 1
