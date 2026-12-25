"""Reliability of a simply supported steel bridge beam.

Failure = bending demand exceeds bending capacity at midspan:

    R = Fy * Z                 capacity  [kN m]
    S = w L^2 / 8 + P L / 4    demand    [kN m]
    g = R - S                  the beam fails when g < 0

Fy (steel strength), w (dead load) and P (live load) are independent random
variables. L and Z are fixed. Units: Fy MPa, w kN/m, P kN, L m, Z m^3.
"""
from dataclasses import dataclass, replace

import numpy as np

NAMES = ("Fy", "w", "P")


@dataclass(frozen=True)
class Beam:
    """One beam design: its span, its safety factor, and the mean and CoV of each input.

    Beams are immutable. Use with_() to get a changed copy.
    """

    name: str = "Baseline"
    L: float = 12.0
    sf: float = 1.6          # central safety factor = mean(R) / mean(S)
    fy_mean: float = 280.0
    fy_cov: float = 0.08     # cov = standard deviation / mean
    w_mean: float = 10.0
    w_cov: float = 0.10
    p_mean: float = 100.0
    p_cov: float = 0.25
    dist: str = "normal"     # "normal" or "lognormal", for all three variables

    def __post_init__(self):
        if self.dist not in ("normal", "lognormal"):
            raise ValueError(f"unknown distribution: {self.dist}")

    @property
    def means(self):
        """Means of (Fy, w, P)."""
        return np.array([self.fy_mean, self.w_mean, self.p_mean])

    @property
    def covs(self):
        """Coefficients of variation of (Fy, w, P)."""
        return np.array([self.fy_cov, self.w_cov, self.p_cov])

    @property
    def mean_demand(self):
        """Midspan bending moment at the mean loads, in kN m."""
        return self.w_mean * self.L**2 / 8 + self.p_mean * self.L / 4

    @property
    def Z(self):
        """Section modulus sized so the beam has the requested safety factor."""
        return self.sf * self.mean_demand / (1000 * self.fy_mean)

    @property
    def coeffs(self):
        """g = coeffs . (Fy, w, P), which is linear in the random variables."""
        return np.array([1000 * self.Z, -self.L**2 / 8, -self.L / 4])

    def to_physical(self, u):
        """Map independent standard normals u (..., 3) to (Fy, w, P)."""
        if self.dist == "normal":
            return self.means * (1 + self.covs * u)
        s = np.sqrt(np.log1p(self.covs**2))
        return self.means * np.exp(s * u - s**2 / 2)

    def g(self, u):
        """Safety margin R - S in kN m at standard normals u (..., 3)."""
        return self.to_physical(u) @ self.coeffs

    def grad_g(self, u):
        """Gradient of g with respect to the standard normals, at one point u."""
        if self.dist == "normal":
            return self.coeffs * self.means * self.covs
        return self.coeffs * self.to_physical(u) * np.sqrt(np.log1p(self.covs**2))

    def with_(self, **kw):
        """Copy with some fields changed, e.g. BASELINE.with_(sf=2, dist="lognormal")."""
        return replace(self, **kw)


BASELINE = Beam()
# Same average safety factor, very different uncertainty.
DESIGN_A = Beam(name="Design A (tight control)", fy_cov=0.05, p_cov=0.15)
DESIGN_B = Beam(name="Design B (loose control)", fy_cov=0.15, p_cov=0.35)
