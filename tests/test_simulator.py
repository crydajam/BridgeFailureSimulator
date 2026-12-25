"""The browser simulator must agree with the Python package.

docs/index.html keeps its maths in <script id="engine">. These tests run that
exact block in Node and compare it with bridge_risk and SciPy.
"""
import itertools
import json
import re
import shutil
import subprocess
from pathlib import Path

import numpy as np
import pytest
from scipy import stats

from bridge_risk import BASELINE, DESIGN_A, DESIGN_B, exact_normal, form, importance_factors
from test_reliability import integrated_pf

PAGE = (Path(__file__).resolve().parent.parent / "docs" / "index.html").read_text(encoding="utf-8")
DESIGNS = {"A": DESIGN_A, "baseline": BASELINE, "B": DESIGN_B}
DISTS = ("normal", "lognormal")

needs_node = pytest.mark.skipif(shutil.which("node") is None, reason="Node.js is not installed")


def run_js(expression, data=None):
    """Evaluate a JS expression that can use Engine and data."""
    engine = re.search(r'<script id="engine">(.*?)</script>', PAGE, re.S).group(1)
    code = (f"{engine}\nconst data = {json.dumps(data)};\n"
            f"process.stdout.write(JSON.stringify({expression}));")
    done = subprocess.run(["node", "-"], input=code, capture_output=True, text=True, timeout=120)
    assert done.returncode == 0, done.stderr
    return json.loads(done.stdout)


def js_beam(beam):
    return {"sf": beam.sf, "fy": beam.fy_cov, "w": beam.w_cov, "p": beam.p_cov, "dist": beam.dist}


def slider(name):
    """(min, max) of a slider on the page, with percentages as fractions."""
    tag = re.search(rf'<input id="{name}" type="range"[^>]*>', PAGE).group(0)
    lo, hi = (float(re.search(rf'{k}="([\d.]+)"', tag).group(1)) for k in ("min", "max"))
    return (lo, hi) if name == "sf" else (lo / 100, hi / 100)


@needs_node
def test_page_uses_the_same_designs():
    assert run_js("[Engine.DESIGNS, Engine.MEAN_DEMAND]") == [
        {k: {f: v for f, v in js_beam(b).items() if f != "dist"} for k, b in DESIGNS.items()},
        BASELINE.mean_demand]


@needs_node
@pytest.mark.parametrize("dist", DISTS)
def test_probabilities_match_python_over_the_whole_slider_range(dist):
    (s0, s1), (f0, f1), (w0, w1), (p0, p1) = map(slider, ("sf", "fy", "w", "p"))
    corners = itertools.product((s0, 1.6, s1), (f0, 0.08, f1), (w0, w1), (p0, 0.25, p1))
    beams = list(DESIGNS.values()) + [
        BASELINE.with_(sf=s, fy_cov=f, w_cov=w, p_cov=p) for s, f, w, p in corners]
    beams = [b.with_(dist=dist) for b in beams]
    got = run_js("data.map(b => ({pf: Engine.failureProbability(b), ...Engine.form(b)}))",
                 [js_beam(b) for b in beams])
    for beam, js in zip(beams, got):
        want = exact_normal(beam)[1] if dist == "normal" else integrated_pf(beam)
        assert js["pf"] == pytest.approx(want, rel=1e-6, abs=1e-14), beam
        assert js["beta"] == pytest.approx(form(beam)[0], rel=1e-8, abs=1e-8), beam
        np.testing.assert_allclose(js["factors"], importance_factors(beam), rtol=1e-6, atol=1e-9)


@needs_node
def test_normal_tail():
    z = np.linspace(-20, 8, 1401).tolist()
    np.testing.assert_allclose(run_js("data.map(Engine.cdf)", z), stats.norm.cdf(z), rtol=1e-11)


@needs_node
def test_intervals_match_scipy():
    cases = [(0, 1), (1, 1), (0, 1_000), (1_000, 1_000), (1, 7), (6, 7), (33, 1_000), (999, 1_000),
             (2, 1_000_000), (1_747, 1_000_000), (500_000, 1_000_000), (160, 100_000_000),
             (3_300_000, 100_000_000), (50_000_000, 100_000_000)]
    for (k, n), got in zip(cases, run_js("data.map(([k, n]) => Engine.interval(k, n))", cases)):
        want = stats.binomtest(k, n).proportion_ci(0.95, method="exact")
        assert got == pytest.approx([want.low, want.high], rel=1e-6), (k, n)


@needs_node
@pytest.mark.parametrize("dist", DISTS)
def test_random_beams_follow_the_model(dist):
    n = 2_000_000
    for beam in (b.with_(dist=dist) for b in DESIGNS.values()):
        fails, mean, sd = run_js("""(() => {
            const next = Engine.sampler(data.beam, 7), names = ["capacity", "dead", "live"];
            let fails = 0; const a = [0, 0, 0], b = [0, 0, 0];
            for (let i = 0; i < data.n; i++) {
              const s = next(); fails += s.failed;
              names.forEach((k, j) => { a[j] += s[k]; b[j] += s[k] ** 2; });
            }
            return [fails, a.map(x => x / data.n), a.map((x, j) => Math.sqrt(b[j] / data.n - (x / data.n) ** 2))];
        })()""", {"beam": js_beam(beam), "n": n})
        want = np.array([768.0, 180.0, 300.0])
        np.testing.assert_allclose(mean, want, rtol=2e-3)
        np.testing.assert_allclose(sd, want * [beam.fy_cov, beam.w_cov, beam.p_cov], rtol=1e-2)
        assert stats.binomtest(fails, n, integrated_pf(beam)).pvalue > 6e-5


@needs_node
@pytest.mark.parametrize("dist", DISTS)
def test_curves_are_densities_of_the_model(dist):
    """Each curve encloses area 1, and its tail readout matches the area past that point."""
    for beam in (b.with_(dist=dist) for b in DESIGNS.values()):
        m = np.linspace(-500, 4000, 9001)
        c = run_js("""(() => { const c = Engine.curves(data.beam);
            return Object.fromEntries(Object.keys(c).map(k => [k, data.m.map(c[k])])); })()""",
                   {"beam": js_beam(beam), "m": m.tolist()})
        for name in ("demand", "capacity"):
            assert np.trapezoid(c[name], m) == pytest.approx(1, abs=1e-6)
            assert np.trapezoid(m * c[name], m) == pytest.approx(480 if name == "demand" else 768, rel=1e-5)
        i = int(np.searchsorted(m, 600))
        assert c["demandAbove"][i] == pytest.approx(np.trapezoid(c["demand"][i:], m[i:]), abs=1e-6)
        assert c["capacityBelow"][i] == pytest.approx(np.trapezoid(c["capacity"][:i + 1], m[:i + 1]), abs=1e-6)


@needs_node
def test_study_guide_answers():
    """The numbers in STUDY_GUIDE.md, 'Predict, then test in the simulator'."""
    base, b = js_beam(BASELINE), js_beam(DESIGN_B)
    beams = [base, {**base, "p": 0.125}, {**base, "fy": 0.04}, {**base, "w": 0.2}, {**b, "sf": 2.0}]
    got = run_js("data.map(Engine.failureProbability)", beams)
    assert [float(f"{p:.2g}") for p in got] == [0.0017, 0.000052, 0.00026, 0.0027, 0.0037]


@needs_node
def test_page_is_built_from_the_current_source(tmp_path):
    """docs/index.html is generated. If this fails, run: node simulator/build.mjs"""
    root = Path(__file__).resolve().parent.parent
    out = tmp_path / "index.html"
    subprocess.run(["node", str(root / "simulator" / "build.mjs"), str(out)], check=True, timeout=120)
    assert out.read_text(encoding="utf-8") == PAGE


def test_page_works_offline():
    assert not re.search(r"""(?:src|href)\s*=|@import|url\((?!#)|fetch\(""", PAGE)
