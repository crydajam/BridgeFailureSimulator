"""Regenerate every figure and results.json. Usage: python run_experiments.py"""
import json
import time
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib.lines import Line2D
from matplotlib.ticker import FuncFormatter, NullLocator, PercentFormatter
from scipy import optimize, stats

from bridge_risk import (BASELINE, DESIGN_A, DESIGN_B, NAMES, exact_normal, form,
                         importance_factors, importance_sampling, monte_carlo)

ROOT = Path(__file__).resolve().parent
FIGS = ROOT / "figures"
SEED = 2026
N_MC, N_IS = 1_000_000, 100_000

DESIGNS = {"A": DESIGN_A, "baseline": BASELINE, "B": DESIGN_B}
LABELS = {"A": "Design A (tight control)", "baseline": "Baseline",
          "B": "Design B (loose control)"}
# Color follows the design in every figure. Only B, the risky one, gets a hue.
COLORS = {"A": "#343841", "baseline": "#8b8f98", "B": "#e0561f"}
# These three match --capacity, --demand and --tested in simulator/style.css.
CAPACITY, DEMAND, TESTED = "#7050e8", "#cf8700", "#1a7f43"
INK, MUTED, GRID, AXIS = "#1a1c21", "#676b74", "#e8e9eb", "#b9bcc2"

plt.rcParams.update({
    "figure.facecolor": "white", "axes.facecolor": "white", "savefig.dpi": 200,
    "font.family": "sans-serif", "font.size": 10.5,
    "font.sans-serif": ["Inter", "Liberation Sans", "Arial", "DejaVu Sans"],
    "text.color": INK, "axes.labelcolor": MUTED, "axes.edgecolor": AXIS,
    "xtick.color": AXIS, "ytick.color": AXIS,
    "xtick.labelcolor": MUTED, "ytick.labelcolor": MUTED,
    "axes.spines.top": False, "axes.spines.right": False,
    "axes.grid": True, "axes.axisbelow": True, "grid.color": GRID, "grid.linewidth": 0.7,
    "lines.linewidth": 2, "lines.solid_capstyle": "round",
    "legend.facecolor": "white", "legend.edgecolor": "none", "legend.framealpha": 1, "legend.labelcolor": MUTED,
})


def sig(p):
    """Probability as readable text: 3.3%, 0.17%, 0.00016%."""
    return f"{float(f'{100 * p:.2g}'):.10f}".rstrip("0").rstrip(".") + "%"


def pct_axis(axis):
    axis.set_major_formatter(FuncFormatter(lambda v, _: f"{100 * v:.10f}".rstrip("0").rstrip(".") + "%"))
    axis.set_minor_locator(NullLocator())


def finish(fig, name, title, subtitle, top=0.82, **kw):
    """Left-aligned title and subtitle above the axes, then save."""
    h = fig.get_figheight()
    fig.text(0.02, 1 - 0.14 / h, title, size=14, weight="medium", va="top")
    fig.text(0.02, 1 - 0.46 / h, subtitle, size=10.5, color=MUTED, va="top", linespacing=1.4)
    fig.tight_layout(rect=(0.01, 0.01, 0.99, top), **kw)
    fig.savefig(FIGS / name)
    plt.close(fig)


def quadrature(beam, m=80):
    """Reference pf: integrate P(Fy < demand / 1000Z) over w and P (Gauss-Hermite)."""
    x, wt = np.polynomial.hermite_e.hermegauss(m)
    wt = wt / wt.sum()
    a, b = np.meshgrid(x, x, indexing="ij")
    phys = beam.to_physical(np.stack([np.zeros_like(a), a, b], -1))
    need = (phys[..., 1] * beam.L**2 / 8 + phys[..., 2] * beam.L / 4) / (1000 * beam.Z)
    if beam.dist == "normal":
        z = (need / beam.fy_mean - 1) / beam.fy_cov
    else:
        s = np.sqrt(np.log1p(beam.fy_cov**2))
        z = (np.log(need / beam.fy_mean) + s**2 / 2) / s
    return float(wt @ stats.norm.cdf(z) @ wt)


def as_dict(e):
    return {"pf": float(e.pf), "se": float(e.se), "ci95": [float(e.lo), float(e.hi)], "n": e.n}


# ---------------------------------------------------------------- numbers

def matching_sf():
    """Safety factor at which B is as reliable as A is at 1.6 (normal inputs)."""
    target, pf_a = exact_normal(DESIGN_A)
    sf = optimize.brentq(lambda s: exact_normal(DESIGN_B.with_(sf=s))[0] - target, 1.01, 50)
    return {"target_beta": float(target), "target_pf": float(pf_a), "design_B_sf": float(sf),
            "design_B_max_beta_as_sf_grows": 1 / DESIGN_B.fy_cov,
            "note": "With normal inputs beta cannot exceed 1 / cov(Fy), however large the safety factor."}


def coverage(seeds=400, n=20_000):
    """How often 95% intervals contain the exact pf (normal inputs)."""
    out = {"seeds": seeds, "n_per_run": n, "nominal": 0.95}
    for key, beam in DESIGNS.items():
        pf = exact_normal(beam)[1]
        out[key] = {}
        for name, method in (("monte_carlo", monte_carlo), ("importance_sampling", importance_sampling)):
            runs = [method(beam, n, seed=SEED + s) for s in range(seeds)]
            out[key][name] = {
                "coverage": float(np.mean([e.lo <= pf <= e.hi for e in runs])),
                "mean_pf_over_exact": float(np.mean([e.pf for e in runs]) / pf),
                "runs_with_zero_failures": sum(e.pf == 0 for e in runs)}
    return out


def collect():
    res = {"settings": {"seed": SEED, "n_monte_carlo": N_MC, "n_importance_sampling": N_IS,
                        "safety_factor": BASELINE.sf, "units": "pf is a probability (0 to 1)"},
           "designs": {}}
    for key, base in DESIGNS.items():
        res["designs"][key] = {"name": LABELS[key]}
        for dist in ("normal", "lognormal"):
            beam = base.with_(dist=dist)
            beta, _ = form(beam)
            ref = quadrature(beam)
            entry = {"quadrature_pf": ref,
                     "form": {"beta": beta, "pf": float(stats.norm.sf(beta))},
                     "monte_carlo": as_dict(monte_carlo(beam, N_MC, seed=SEED)),
                     "importance_sampling": as_dict(importance_sampling(beam, N_IS, seed=SEED)),
                     "importance_factors": dict(zip(NAMES, map(float, importance_factors(beam)))),
                     "monte_carlo_n_for_10pct_relative_se": int(np.ceil((1 - ref) / (ref * 0.1**2)))}
            if dist == "normal":
                b, p = exact_normal(beam)
                entry["exact"] = {"beta": float(b), "pf": float(p)}
            res["designs"][key][dist] = entry
    d = res["designs"]
    res["failure_ratio_B_over_A"] = {k: d["B"][k]["quadrature_pf"] / d["A"][k]["quadrature_pf"]
                                     for k in ("normal", "lognormal")}
    res["safety_factor_B_needs_to_match_A"] = matching_sf()
    res["interval_coverage"] = coverage()
    return res


# ---------------------------------------------------------------- figures

def fig_same_safety_factor():
    fig, axes = plt.subplots(2, 1, figsize=(8, 6.4), sharex=True, sharey=True)
    x = np.linspace(0, 1250, 1500)
    for ax, key in zip(axes, "AB"):
        b = DESIGNS[key]
        r_mean, s_mean = b.sf * b.mean_demand, b.mean_demand
        r_sd = r_mean * b.fy_cov
        s_sd = np.hypot(b.w_mean * b.w_cov * b.L**2 / 8, b.p_mean * b.p_cov * b.L / 4)
        for mean, sd, c in ((s_mean, s_sd, DEMAND), (r_mean, r_sd, CAPACITY)):
            y = stats.norm.pdf(x, mean, sd)
            ax.fill_between(x, y, color=c, alpha=0.12, lw=0)
            ax.plot(x, y, color=c)
            ax.plot([mean, mean], [0, stats.norm.pdf(mean, mean, sd)], color=MUTED, lw=1.5, dashes=(4, 2.7))
        ax.set_title(LABELS[key], loc="left", size=11.5, weight="medium", pad=8)
        beta, pf = exact_normal(b)
        ax.text(0.985, 0.93, f"{sig(pf)} fail", transform=ax.transAxes, size=17, weight="medium", ha="right", va="top")
        ax.text(0.985, 0.70, f"about 1 in {float(f'{1 / pf:.2g}'):,.0f}\nreliability index β = {beta:.2f}",
                transform=ax.transAxes, color=MUTED, ha="right", va="top", linespacing=1.4)
        ax.set_yticks([])
        ax.spines["left"].set_visible(False)
        ax.grid(False)
        ax.set_ylim(0)
    axes[1].set_xlim(0, 1250)
    axes[1].xaxis.set_major_formatter(FuncFormatter(lambda v, _: f"{v:,.0f}"))
    axes[1].set_xlabel("Bending moment (kN·m). Dashed lines mark the means, 480 and 768.")
    axes[0].legend(handles=[Line2D([], [], color=DEMAND, label="Demand from loads"),
                            Line2D([], [], color=CAPACITY, label="Beam capacity")],
                   loc="upper left", borderaxespad=0.2)
    finish(fig, "same_safety_factor.png", "Same safety factor, very different risk",
           "Both beams are 1.6 times stronger than their average load. Design B varies more, so its curves overlap far more.",
           top=0.88, h_pad=2)


def fig_convergence(reps=200, n_max=1_000_000):
    pf = exact_normal(BASELINE)[1]
    marks = np.unique(np.logspace(3, np.log10(n_max), 60).astype(int))
    counts = np.empty((reps, marks.size))
    for r in range(reps):
        rng = np.random.default_rng([SEED, r])
        fails = np.flatnonzero(BASELINE.g(rng.standard_normal((n_max, 3))) < 0)
        counts[r] = np.searchsorted(fails, marks)     # failures among the first n samples
    k = counts[0]
    lo = np.where(k > 0, stats.beta.ppf(0.025, np.maximum(k, 1), marks - k + 1), 0)
    hi = stats.beta.ppf(0.975, k + 1, marks - k)
    pick = np.searchsorted(marks, np.logspace(3, np.log10(n_max), 7).astype(int))
    rms = np.sqrt(np.mean((counts / marks / pf - 1) ** 2, axis=0))[pick]

    fig, (a, b) = plt.subplots(1, 2, figsize=(10.5, 4.6))
    a.fill_between(marks, lo, hi, color=TESTED, alpha=0.16, lw=0, label="95% interval")
    a.axhline(pf, color=MUTED, lw=1.5, dashes=(4, 2.7), label=f"Exact, {sig(pf)}")
    a.plot(marks, k / marks, color=TESTED, label="Running estimate")
    a.set_xscale("log")
    a.set_ylim(0, 0.008)
    pct_axis(a.yaxis)
    a.set_title("One run settles on the exact answer", loc="left", size=11.5, weight="medium", pad=10)
    a.set_ylabel("Estimated failure probability")
    a.legend(loc="upper right")
    theory = np.sqrt((1 - pf) / (pf * marks))
    b.plot(marks, theory, color=MUTED, lw=1.5, dashes=(4, 2.7), label="Theory, proportional to 1/√n")
    b.plot(marks[pick], rms, "o", ms=8, color=TESTED, mec="white", mew=1.5,
           label=f"Measured over {reps} runs")
    b.set_xscale("log")
    b.set_yscale("log")
    b.set_ylim(0.015, 1.2)
    b.set_yticks([0.02, 0.05, 0.1, 0.2, 0.5, 1])
    b.yaxis.set_major_formatter(PercentFormatter(1, decimals=0))
    b.yaxis.set_minor_locator(NullLocator())
    b.set_title("100 times the samples, one tenth the error", loc="left", size=11.5, weight="medium", pad=10)
    b.set_ylabel("Typical (RMS) relative error")
    b.legend(loc="upper right")
    for ax in (a, b):
        ax.xaxis.set_minor_locator(NullLocator())
        ax.set_xticks([1e3, 1e4, 1e5, 1e6], ["1K", "10K", "100K", "1M"])
        ax.set_xlabel("Simulated beams, n")
    finish(fig, "convergence.png", "Monte Carlo closes in on the exact answer, slowly",
           "Baseline beam, normal inputs", top=0.85, w_pad=3)
    return {"replicates": reps, "n": marks[pick].tolist(), "rms_relative_error": rms.tolist(),
            "theory": theory[pick].tolist()}


def fig_sweep(match):
    fig, ax = plt.subplots(figsize=(8.4, 5.2))
    sfs = np.linspace(1, 4.2, 400)
    floor = 1e-8
    for key in ("B", "baseline", "A"):
        pf = np.array([exact_normal(DESIGNS[key].with_(sf=s))[1] for s in sfs])
        ax.plot(sfs, pf, color=COLORS[key], label=LABELS[key])
        ax.plot(1.6, exact_normal(DESIGNS[key])[1], "o", ms=9, color=COLORS[key], mec="white", mew=1.5, zorder=5)
    ax.plot([1.6, match["design_B_sf"]], [match["target_pf"]] * 2, color=MUTED, lw=1.5, dashes=(4, 2.7), zorder=1)
    ax.plot(match["design_B_sf"], match["target_pf"], "o", ms=9, color=COLORS["B"], mec="white", mew=1.5, zorder=5)
    ax.annotate(f"B needs a factor of {match['design_B_sf']:.1f}\nto be as safe as A at 1.6",
                (match["design_B_sf"], match["target_pf"]), xytext=(0, -14), textcoords="offset points",
                ha="center", va="top", linespacing=1.4,
                bbox={"facecolor": "white", "edgecolor": "none", "pad": 1})
    ax.set_yscale("log")
    ax.set_ylim(floor, 1)
    ax.set_xlim(1, 4.3)
    ax.set_yticks([1, 1e-2, 1e-4, 1e-6, 1e-8])
    pct_axis(ax.yaxis)
    ax.set_xlabel("Central safety factor (mean capacity ÷ mean demand)")
    ax.set_ylabel("Failure probability (log scale)")
    ax.legend(loc="upper right")
    finish(fig, "safety_factor_sweep.png", "A bigger safety factor helps less when inputs vary more",
           "Exact failure probability, normal inputs. Dots at 1.6 mark the three designs.", top=0.88)


def fig_distribution(res):
    fig, ax = plt.subplots(figsize=(8.4, 3.9))
    for y, key in enumerate(("A", "baseline", "B")):
        d, c = res["designs"][key], COLORS[key]
        e = {k: d[k]["importance_sampling"] for k in ("normal", "lognormal")}
        ax.plot([e["normal"]["pf"], e["lognormal"]["pf"]], [y, y], color=AXIS, lw=1.5, zorder=1)
        for k, face, tick in (("normal", c, "white" if key == "A" else INK), ("lognormal", "white", INK)):
            ax.plot(e[k]["ci95"], [y, y], color=tick, lw=1, zorder=4)
            ax.plot(e[k]["pf"], y, "o", ms=10, mfc=face, mec=c, mew=2, zorder=3)
        ratio = e["lognormal"]["pf"] / e["normal"]["pf"]
        ax.annotate(f"×{ratio:.2g}" if ratio < 10 else f"×{ratio:.0f}",
                    (np.sqrt(e["normal"]["pf"] * e["lognormal"]["pf"]), y),
                    xytext=(0, 10), textcoords="offset points", ha="center", weight="medium")
    ax.set_xscale("log")
    ax.set_xlim(5e-7, 0.2)
    ax.set_xticks([1e-6, 1e-5, 1e-4, 1e-3, 1e-2, 1e-1])
    pct_axis(ax.xaxis)
    ax.set_ylim(2.5, -0.6)
    ax.set_yticks(range(3), [LABELS[k] for k in ("A", "baseline", "B")])
    ax.tick_params(axis="y", length=0)
    ax.grid(axis="y", visible=False)
    ax.set_xlabel("Failure probability (log scale), importance sampling")
    ax.legend(handles=[Line2D([], [], marker="o", ls="", ms=9, mfc=MUTED, mec=MUTED, mew=2, label="Normal inputs"),
                       Line2D([], [], marker="o", ls="", ms=9, mfc="white", mec=MUTED, mew=2, label="Lognormal inputs")],
              loc="lower left", borderaxespad=0.6)
    finish(fig, "distribution_choice.png", "The assumed distribution matters most for the safest design",
           "Same means and spreads, different shape. The tick inside each dot is its 95% interval.", top=0.85)


def fig_importance(res):
    fig, ax = plt.subplots(figsize=(8.4, 4.4))
    width, keys = 0.2, ("A", "baseline", "B")
    for i, key in enumerate(keys):
        f = res["designs"][key]["normal"]["importance_factors"]
        for j, name in enumerate(NAMES):
            x = j + (i - 1) * (width + 0.02)
            ax.bar(x, f[name], width, color=COLORS[key], label=LABELS[key] if j == 0 else None)
            ax.annotate(f"{f[name]:.0%}", (x, f[name]), xytext=(0, 4), textcoords="offset points", ha="center")
    ax.set_xticks(range(3), ["Steel strength, Fy", "Dead load, w", "Live load, P"])
    ax.tick_params(axis="x", length=0, labelsize=11)
    ax.grid(False)                                    # every bar carries its value
    ax.set_yticks([])
    ax.spines["left"].set_visible(False)
    ax.set_ylim(0, 0.72)
    ax.legend(loc="upper center", ncols=3, columnspacing=1.6, handlelength=1, handleheight=1)
    finish(fig, "importance_factors.png", "Steel strength and live load drive the risk",
           "Share of the variance in the safety margin, normal inputs. Shares sum to 100% within a design.", top=0.86)


def main():
    t = time.time()
    FIGS.mkdir(exist_ok=True)
    res = collect()
    fig_same_safety_factor()
    res["convergence"] = fig_convergence()
    fig_sweep(res["safety_factor_B_needs_to_match_A"])
    fig_distribution(res)
    fig_importance(res)
    (ROOT / "results.json").write_text(json.dumps(res, indent=2) + "\n")
    print(f"Wrote 5 figures and results.json in {time.time() - t:.0f} s")


if __name__ == "__main__":
    main()
