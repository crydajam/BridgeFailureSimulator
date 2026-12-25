"""Four ways to get the failure probability pf = P(g < 0)."""
from dataclasses import dataclass

import numpy as np
from scipy import stats

from .model import Beam


@dataclass(frozen=True)
class Estimate:
    """A simulated failure probability.

    pf is the estimate, se its standard error, (lo, hi) the confidence interval and
    n the number of samples.
    """

    pf: float
    se: float
    lo: float
    hi: float
    n: int


def exact_normal(beam: Beam):
    """(beta, pf). A linear combination of independent normals is normal."""
    if beam.dist != "normal":
        raise ValueError("the closed form only holds for normal inputs")
    mu = beam.coeffs @ beam.means
    sigma = np.sqrt(np.sum((beam.coeffs * beam.means * beam.covs) ** 2))
    beta = mu / sigma
    return beta, stats.norm.sf(beta)


def monte_carlo(beam: Beam, n=1_000_000, seed=0, conf=0.95, chunk=1_000_000):
    """Count failures in n random beams. Interval: Clopper-Pearson (binomial)."""
    rng = np.random.default_rng(seed)
    k = 0
    for start in range(0, n, chunk):
        k += int(np.sum(beam.g(rng.standard_normal((min(chunk, n - start), 3))) < 0))
    pf, a = k / n, 1 - conf
    lo = stats.beta.ppf(a / 2, k, n - k + 1) if k > 0 else 0.0
    hi = stats.beta.ppf(1 - a / 2, k + 1, n - k) if k < n else 1.0
    return Estimate(pf, np.sqrt(pf * (1 - pf) / n), float(lo), float(hi), n)


def form(beam: Beam, tol=1e-10, max_iter=200):
    """First-order reliability method: (beta, u_star).

    u_star is the most likely failure point in standard normal space and beta
    is its distance from the origin. Phi(-beta) is exact for normal inputs and
    an approximation for lognormal inputs, where the failure surface is curved.
    """
    u = np.zeros(3)
    for _ in range(max_iter):
        grad = beam.grad_g(u)
        new = (grad @ u - beam.g(u)) / (grad @ grad) * grad
        if np.linalg.norm(new - u) < tol:
            break
        u = new
    else:
        raise RuntimeError("FORM did not converge")
    beta = np.linalg.norm(new) * (1 if beam.g(np.zeros(3)) > 0 else -1)
    return float(beta), new


def importance_sampling(beam: Beam, n=100_000, seed=0, conf=0.95):
    """Sample around the most likely failure point, then reweight.

    Each sample gets weight phi(u) / phi(u - u_star), so the estimate stays
    unbiased while about half the samples are failures.
    """
    beta, us = form(beam)
    u = np.random.default_rng(seed).standard_normal((n, 3)) + us
    # If failure is the likely outcome, the rare event to sample is survival.
    failed = beam.g(u) < 0
    event = failed if beta >= 0 else ~failed
    y = np.where(event, np.exp(-u @ us + us @ us / 2), 0.0)
    pf, se = y.mean(), y.std(ddof=1) / np.sqrt(n)
    if beta < 0:
        pf = 1 - pf
    z = stats.norm.ppf(0.5 + conf / 2)
    return Estimate(float(pf), float(se), float(max(0, pf - z * se)),
                    float(min(1, pf + z * se)), n)


def importance_factors(beam: Beam):
    """Share of the uncertainty in g due to each of (Fy, w, P). Sums to 1."""
    _, us = form(beam)
    grad = beam.grad_g(us)  # parallel to us, and still defined when us = 0
    return grad**2 / (grad @ grad)
