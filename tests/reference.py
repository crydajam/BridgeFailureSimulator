"""A reference failure probability that shares no code with bridge_risk's methods."""
import numpy as np
from scipy import stats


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
