"""Independent checks: reference values here are not computed with bridge_risk.

Random estimates are compared at Z_TOL standard errors (two-sided chance of a
false alarm about 6e-5 per comparison), with fixed seeds.
"""
import numpy as np
import pytest
from scipy import integrate, optimize, stats

from bridge_risk import (BASELINE, DESIGN_A, DESIGN_B, exact_normal, form,
                         importance_factors, importance_sampling, monte_carlo)

Z_TOL = 4.0
DESIGNS = [BASELINE, DESIGN_A, DESIGN_B]
IDS = ["baseline", "A", "B"]
LOGNORMAL = [b.with_(dist="lognormal") for b in DESIGNS]
each_design = pytest.mark.parametrize("beam", DESIGNS, ids=IDS)
each_lognormal = pytest.mark.parametrize("beam", LOGNORMAL, ids=IDS)


def integrated_pf(beam, half_width=10.0, points=801):
    """pf = E[P(Fy < S / Z | w, P)], by the trapezoid rule over w and P."""
    z = np.linspace(-half_width, half_width, points)
    weight = stats.norm.pdf(z) * (z[1] - z[0])

    def marginal(mean, cov):
        if beam.dist == "normal":
            return mean + mean * cov * z
        s = np.sqrt(np.log(1 + cov**2))
        return np.exp(np.log(mean) - s**2 / 2 + s * z)

    w = marginal(beam.w_mean, beam.w_cov)[:, None]
    p = marginal(beam.p_mean, beam.p_cov)[None, :]
    demand = w * beam.L**2 / 8 + p * beam.L / 4                # kN m
    mean_demand = beam.w_mean * beam.L**2 / 8 + beam.p_mean * beam.L / 4
    fy = demand * beam.fy_mean / (beam.sf * mean_demand)       # strength needed, MPa
    if beam.dist == "normal":
        cdf = stats.norm.cdf(fy, beam.fy_mean, beam.fy_mean * beam.fy_cov)
    else:
        s = np.sqrt(np.log(1 + beam.fy_cov**2))
        cdf = stats.lognorm.cdf(fy, s, scale=beam.fy_mean * np.exp(-s**2 / 2))
    return weight @ cdf @ weight


# --- mechanics ---------------------------------------------------------------

def test_midspan_moment_from_statics():
    """Integrate the shear force from the support to midspan."""
    L, w, P = 12.0, 10.0, 100.0
    reaction = (w * L + P) / 2
    moment, _ = integrate.quad(lambda x: reaction - w * x, 0, L / 2)
    assert moment == pytest.approx(480.0)
    assert BASELINE.mean_demand == pytest.approx(moment)


def test_capacity_units():
    """MPa * m^3 = 1e6 N/m^2 * m^3 = 1e6 N m = 1000 kN m."""
    capacity_knm = BASELINE.fy_mean * 1e6 * BASELINE.Z / 1e3
    assert capacity_knm == pytest.approx(1.6 * 480.0)


@each_design
def test_designs_share_the_same_average_safety_factor(beam):
    capacity = 1000 * beam.Z * beam.fy_mean
    assert capacity / beam.mean_demand == pytest.approx(1.6)


# --- distributions -----------------------------------------------------------

@pytest.mark.parametrize("beam", DESIGNS + LOGNORMAL)
def test_marginal_mean_and_cov(beam):
    z = np.linspace(-12, 12, 4001)
    weight = stats.norm.pdf(z) * (z[1] - z[0])
    x = beam.to_physical(np.column_stack([z, z, z]))
    mean = weight @ x
    cov = np.sqrt(weight @ (x - mean) ** 2) / mean
    np.testing.assert_allclose(mean, [beam.fy_mean, beam.w_mean, beam.p_mean], rtol=1e-9)
    np.testing.assert_allclose(cov, [beam.fy_cov, beam.w_cov, beam.p_cov], rtol=1e-9)


# --- failure probability -----------------------------------------------------

@each_design
def test_closed_form_matches_integration(beam):
    assert exact_normal(beam)[1] == pytest.approx(integrated_pf(beam), rel=1e-6)


@pytest.mark.parametrize("beam", DESIGNS + LOGNORMAL)
def test_simulations_match_integration(beam):
    pf = integrated_pf(beam)
    n = 1_000_000
    mc = monte_carlo(beam, n=n, seed=11)
    # Exact binomial test, since Design A gives only a handful of failures.
    alpha = 2 * stats.norm.sf(Z_TOL)
    assert stats.binomtest(round(mc.pf * n), n, pf).pvalue > alpha
    sampled = importance_sampling(beam, seed=11)
    assert abs(sampled.pf - pf) < Z_TOL * sampled.se


@each_design
def test_importance_sampling_is_unbiased_with_honest_errors(beam):
    pf, reps = integrated_pf(beam), 200
    runs = [importance_sampling(beam, n=20_000, seed=s) for s in range(reps)]
    z = np.array([(r.pf - pf) / r.se for r in runs])
    assert abs(z.mean()) < Z_TOL / np.sqrt(reps)
    assert abs(z.std(ddof=1) - 1) < Z_TOL / np.sqrt(2 * (reps - 1))


# --- confidence interval -----------------------------------------------------

@pytest.mark.parametrize("beam, n", [(DESIGN_B, 20_000), (BASELINE, 5_000), (DESIGN_A, 1_000)])
def test_interval_matches_scipy(beam, n):
    est = monte_carlo(beam, n=n, seed=3)
    ref = stats.binomtest(round(est.pf * n), n).proportion_ci(0.95, method="exact")
    assert (est.lo, est.hi) == pytest.approx((ref.low, ref.high), rel=1e-9)


def test_zero_failures_still_gives_a_useful_upper_bound():
    est = monte_carlo(DESIGN_A, n=1_000, seed=3)
    assert est.pf == 0 and est.lo == 0
    assert est.hi == pytest.approx(1 - 0.025 ** (1 / 1_000))


def test_interval_when_every_beam_fails():
    est = monte_carlo(BASELINE.with_(sf=0.05), n=100)
    assert est.pf == 1 and est.hi == 1 and 0.9 < est.lo < 1


# --- FORM --------------------------------------------------------------------

@pytest.mark.parametrize("beam", DESIGNS + LOGNORMAL)
def test_form_matches_constrained_optimizer(beam):
    """beta is the shortest distance from the origin to g = 0."""
    scale = beam.mean_demand
    best = min(
        (optimize.minimize(lambda u: u @ u, start, method="SLSQP", options={"ftol": 1e-13},
                           constraints={"type": "eq", "fun": lambda u: beam.g(u) / scale})
         for start in ([-1.0, 1, 1], [-3.0, 0, 3], [0.0, 0, 5])),
        key=lambda r: r.fun if r.success else np.inf)
    assert best.success
    beta, u_star = form(beam)
    assert beta == pytest.approx(np.sqrt(best.fun), rel=1e-5)
    assert beam.g(u_star) == pytest.approx(0, abs=1e-6 * scale)


@each_design
def test_form_is_exact_for_normal_inputs(beam):
    assert form(beam)[0] == pytest.approx(exact_normal(beam)[0], rel=1e-10)


@each_design
def test_importance_factors_are_variance_shares(beam):
    parts = np.array([beam.sf * beam.mean_demand * beam.fy_cov,
                      beam.w_mean * beam.L**2 / 8 * beam.w_cov,
                      beam.p_mean * beam.L / 4 * beam.p_cov]) ** 2
    np.testing.assert_allclose(importance_factors(beam), parts / parts.sum(), rtol=1e-9)


# --- edge cases --------------------------------------------------------------

def test_safety_factor_of_one_is_a_coin_flip():
    beam = BASELINE.with_(sf=1.0)
    beta, pf = exact_normal(beam)
    assert beta == pytest.approx(0, abs=1e-9) and pf == pytest.approx(0.5)
    est = importance_sampling(beam, seed=5)
    assert abs(est.pf - 0.5) < Z_TOL * est.se


@pytest.mark.parametrize("dist", ["normal", "lognormal"])
def test_safety_factor_below_one(dist):
    beam = BASELINE.with_(sf=0.8, dist=dist)
    pf = integrated_pf(beam)
    assert pf > 0.5 and form(beam)[0] < 0
    est = monte_carlo(beam, n=200_000, seed=5)
    assert abs(est.pf - pf) < Z_TOL * est.se


def test_rejects_unknown_distribution_and_misused_closed_form():
    with pytest.raises(ValueError):
        BASELINE.with_(dist="uniform")
    with pytest.raises(ValueError):
        exact_normal(LOGNORMAL[0])


@pytest.mark.parametrize("chunk", [1, 999, 1_000, 1_001, 2_500, 9_999])
def test_chunk_size_does_not_change_the_result(chunk):
    n = 2_500
    assert monte_carlo(DESIGN_B, n=n, seed=2, chunk=chunk) == monte_carlo(DESIGN_B, n=n, seed=2)
