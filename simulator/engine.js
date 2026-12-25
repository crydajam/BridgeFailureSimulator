/* The maths, with no page access. tests/test_simulator.py runs this block in Node
   and checks it against bridge_risk and SciPy. Moments are in kN m. */
const Engine = (() => {
  const DEAD = 180, LIVE = 300, MEAN_DEMAND = DEAD + LIVE;   // w L^2 / 8 and P L / 4 at the means
  const DESIGNS = {
    A: { sf: 1.6, fy: 0.05, w: 0.10, p: 0.15 },
    baseline: { sf: 1.6, fy: 0.08, w: 0.10, p: 0.25 },
    B: { sf: 1.6, fy: 0.15, w: 0.10, p: 0.35 },
  };

  /* erfc for x >= 0 with small relative error far into the tail. */
  function erfcPos(x) {
    if (x < 2) {                                   // Taylor series for erf
      let term = x, sum = x;
      for (let n = 1; Math.abs(term) > 1e-17 * sum; n++) { term *= -x * x / n; sum += term / (2 * n + 1); }
      return 1 - 2 / Math.sqrt(Math.PI) * sum;
    }
    let f = x;                                     // continued fraction
    for (let k = x > 6 ? 20 : 90; k > 0; k--) f = x + k / 2 / f;
    return Math.exp(-x * x) / (f * Math.sqrt(Math.PI));
  }
  const cdf = z => z < 0 ? erfcPos(-z / Math.SQRT2) / 2 : 1 - erfcPos(z / Math.SQRT2) / 2;
  const density = z => Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI);

  /* One input as a multiple of its mean: value(u), its inverse, and d value / du. */
  function variable(cov, dist) {
    if (dist === "normal") return { value: u => 1 + cov * u, z: x => (x - 1) / cov, slope: () => cov };
    const s = Math.sqrt(Math.log1p(cov * cov));
    const value = u => Math.exp(s * u - s * s / 2);
    return { value, z: x => x > 0 ? (Math.log(x) + s * s / 2) / s : -Infinity, slope: u => s * value(u) };
  }
  const inputs = b => ({ fy: variable(b.fy, b.dist), w: variable(b.w, b.dist), p: variable(b.p, b.dist) });

  /* Trapezoid nodes for a standard normal. */
  function nodes(half, step) {
    const out = [];
    for (let i = -Math.round(half / step); i * step <= half + 1e-9; i++) out.push([i * step, density(i * step) * step]);
    return out;
  }
  const FINE = nodes(9, 0.05), COARSE = nodes(7, 0.1);

  function failureProbability(b) {
    if (b.dist === "normal") return cdf(-form(b).beta);
    const v = inputs(b), live = FINE.map(([u, wt]) => [LIVE * v.p.value(u), wt]);
    let total = 0;
    for (const [u, wt] of FINE) {
      const dead = DEAD * v.w.value(u);
      let inner = 0;
      for (const [l, wl] of live) inner += wl * cdf(v.fy.z((dead + l) / (b.sf * MEAN_DEMAND)));
      total += wt * inner;
    }
    return Math.min(1, total);
  }

  /* First-order reliability method: distance to the most likely failure point. */
  function form(b) {
    const v = [variable(b.fy, b.dist), variable(b.w, b.dist), variable(b.p, b.dist)];
    const c = [b.sf * MEAN_DEMAND, -DEAD, -LIVE];
    const g = u => c.reduce((t, ci, i) => t + ci * v[i].value(u[i]), 0);
    const grad = u => c.map((ci, i) => ci * v[i].slope(u[i]));
    let u = [0, 0, 0];
    for (let iter = 0; iter < 500; iter++) {
      const d = grad(u), dd = d.reduce((t, x) => t + x * x, 0);
      const step = (d.reduce((t, x, i) => t + x * u[i], 0) - g(u)) / dd;
      const next = d.map(x => step * x), move = Math.hypot(...next.map((x, i) => x - u[i]));
      u = next;
      if (move < 1e-10) {
        const e = grad(u), ee = e.reduce((t, x) => t + x * x, 0);
        return { beta: Math.hypot(...u) * (g([0, 0, 0]) > 0 ? 1 : -1), factors: e.map(x => x * x / ee) };
      }
    }
    throw new Error("FORM did not converge");
  }

  /* Curves for the chart: density, and the chance of landing past a moment m. */
  function curves(b) {
    const v = inputs(b), mean = b.sf * MEAN_DEMAND;
    const pdf = (x, m, mu) => { const z = x.z(m / mu); return isFinite(z) ? density(z) / (mu * x.slope(z)) : 0; };
    const mix = f => COARSE.reduce((t, [u, wt]) => t + wt * f(DEAD * v.w.value(u)), 0);
    return {
      capacity: m => pdf(v.fy, m, mean),
      demand: m => mix(dead => pdf(v.p, m - dead, LIVE)),
      capacityBelow: m => cdf(v.fy.z(m / mean)),
      demandAbove: m => mix(dead => cdf(-v.p.z((m - dead) / LIVE))),
    };
  }

  /* Seeded generator (sfc32) turned into random beams. */
  function sampler(b, seed) {
    let a = seed | 0, c = 0x9e3779b9 | 0, d = 0x243f6a88 | 0, n = 1, spare = NaN;
    const uniform = () => {
      const t = (a + c | 0) + n | 0; n = n + 1 | 0;
      a = c ^ c >>> 9; c = d + (d << 3) | 0; d = (d << 21 | d >>> 11) + t | 0;
      return ((t >>> 0) + 0.5) / 4294967296;
    };
    for (let i = 0; i < 20; i++) uniform();
    const normal = () => {                          // Box-Muller gives two at a time
      if (spare === spare) { const s = spare; spare = NaN; return s; }
      const r = Math.sqrt(-2 * Math.log(uniform())), t = 2 * Math.PI * uniform();
      spare = r * Math.sin(t);
      return r * Math.cos(t);
    };
    const v = inputs(b), mean = b.sf * MEAN_DEMAND;
    return () => {
      const capacity = mean * v.fy.value(normal()), dead = DEAD * v.w.value(normal()), live = LIVE * v.p.value(normal());
      return { capacity, dead, live, demand: dead + live, failed: capacity < dead + live };
    };
  }

  /* log gamma, Stirling series after shifting x up. */
  function lgamma(x) {
    let shift = 0;
    while (x < 15) shift -= Math.log(x++);
    const r = 1 / (x * x);
    return shift + (x - 0.5) * Math.log(x) - x + 0.5 * Math.log(2 * Math.PI)
      + (1 / 12 - r * (1 / 360 - r * (1 / 1260 - r / 1680))) / x;
  }
  /* Regularised incomplete beta function, by continued fraction. */
  function betaCdf(x, a, b) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    if (x > (a + 1) / (a + b + 2)) return 1 - betaCdf(1 - x, b, a);
    const front = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log1p(-x)) / a;
    const tiny = 1e-300, safe = q => Math.abs(q) < tiny ? tiny : q;
    let c = 1, d = 1 / safe(1 - (a + b) * x / (a + 1)), h = d;
    for (let m = 1; m < 50000; m++) {
      let k = m * (b - m) * x / ((a + 2 * m - 1) * (a + 2 * m));
      d = 1 / safe(1 + k * d); c = safe(1 + k / c); h *= d * c;
      k = -(a + m) * (a + b + m) * x / ((a + 2 * m) * (a + 2 * m + 1));
      d = 1 / safe(1 + k * d); c = safe(1 + k / c);
      h *= d * c;
      if (Math.abs(d * c - 1) < 1e-14) break;
    }
    return front * h;
  }
  function betaQuantile(q, a, b) {
    let lo = 0, hi = 1;
    for (let i = 0; i < 200 && hi - lo > 1e-12 * hi; i++) {
      const mid = (lo + hi) / 2;
      if (betaCdf(mid, a, b) < q) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  }
  /* 95% Clopper-Pearson interval for k failures in n beams. */
  const interval = (k, n) => [
    k === 0 ? 0 : k === n ? 0.025 ** (1 / n) : betaQuantile(0.025, k, n - k + 1),
    k === n ? 1 : k === 0 ? -Math.expm1(Math.log(0.025) / n) : betaQuantile(0.975, k + 1, n - k),
  ];

  return { DESIGNS, MEAN_DEMAND, cdf, failureProbability, form, curves, sampler, interval };
})();
