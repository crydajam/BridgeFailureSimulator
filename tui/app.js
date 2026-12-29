/* The app: settings, tests, the five screens and the keys. build.mjs joins this file to engine.js,
   host.js, screen.js and bridge.js, and wraps the result in the two launchers. */

/* ---------- numbers as text ---------- */
const plain = x => {                       // never in the 1e-7 form
  const [m, e] = String(x).split("e-");
  return e ? "0." + "0".repeat(e - 1) + m.replace(".", "") : m;
};
const digits = (x, d = 2) => plain(Number(x.toPrecision(d)));
const pct = (x, d = 2) => digits(100 * x, x > 0.99 && x < 1 ? 4 : d) + "%";
const TINY = 1e-12, riskText = p => p < TINY ? "under 0.0000000001%" : pct(p);
const whole = x => String(Math.round(x)).replace(/\B(?=(\d{3})+$)/g, ",");
const short = n => n < 1e3 ? String(n) : n < 1e6 ? n / 1e3 + "K" : n / 1e6 + "M";
const oneIn = p => p < TINY ? "less than 1 in a trillion" : p > 0.1 ? `about ${Math.round(p * 100)} in 100` : `about 1 in ${whole(Number((1 / p).toPrecision(2)))}`;
const upper = s => s[0].toUpperCase() + s.slice(1);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const beams = n => `${whole(n)} ${n === 1 ? "beam" : "beams"}`;

/* ---------- settings ---------- */
const FIELDS = [      // min, max and step match the sliders in simulator/page.html
  { key: "sf", name: "Safety factor", color: "safety", min: 1, max: 4, step: 0.05, show: v => v.toFixed(2) },
  { key: "fy", name: "Steel strength varies by", color: "capacity", min: 0.02, max: 0.3, step: 0.005, show: v => digits(100 * v, 3) + "%" },
  { key: "w", name: "Dead load varies by", color: "dead", min: 0.02, max: 0.3, step: 0.005, show: v => digits(100 * v, 3) + "%" },
  { key: "p", name: "Live load varies by", color: "demand", min: 0.02, max: 0.5, step: 0.005, show: v => digits(100 * v, 3) + "%" },
];
const INPUTS = [["Steel strength", "capacity"], ["Dead load", "dead"], ["Live load", "demand"]];
const PRESETS = [["A", "A"], ["baseline", "Baseline"], ["B", "B"]];
const TABS = ["Bench", "Charts", "Factor", "Guess", "System"];
const TARGETS = [1e-2, 1e-3, 1e-4, 1e-5, 1e-6, 1e-7];
const MAX_TESTS = 1e8, MEAN = Engine.MEAN_DEMAND;

let beam = { ...Engine.DESIGNS.baseline, dist: "normal" };
let tab = 0, focus = 1, target = 3, tests, note = "";
const isPreset = k => Object.entries(Engine.DESIGNS[k]).every(([f, v]) => Math.abs(beam[f] - v) < 1e-9);

/* ---------- risk ----------
   With normal inputs the answer is instant. With lognormal inputs it can take half a second in the
   smallest runtime, so a first-order estimate shows at once and the exact value replaces it. */
const known = new Map(), queue = [];
const keyOf = b => [b.sf.toFixed(4), b.fy.toFixed(4), b.w.toFixed(4), b.p.toFixed(4), b.dist].join();
const estimate = b => { try { return Engine.cdf(-Engine.form(b).beta); } catch { return null; } };
function riskOf(b) {
  const key = keyOf(b);
  if (known.has(key)) return { p: known.get(key), exact: true };
  if (b.dist === "normal") { const p = Engine.failureProbability(b); known.set(key, p); return { p, exact: true }; }
  if (!queue.some(q => q.key === key)) queue.push({ key, b });
  return { p: estimate(b) ?? 0, exact: false };
}
function solveNext() {
  const job = queue.pop();                 // newest first: it is what the user is looking at
  if (!job) return false;
  known.set(job.key, Engine.failureProbability(job.b));
  return true;
}

/* The safety factor that brings a beam's risk down to p. The estimate finds it, then one exact
   answer at a time corrects the estimate. Infinity: no factor up to 10 gets there. */
const factors = new Map();
function factorFor(b, p) {
  const key = keyOf({ ...b, sf: 1 }) + p;
  if (factors.has(key)) return factors.get(key);
  const find = goal => {
    let lo = 1, hi = 10;
    if ((estimate({ ...b, sf: hi }) ?? 1) > goal) return Infinity;
    if (estimate({ ...b, sf: lo }) <= goal) return 1;
    for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (estimate({ ...b, sf: mid }) > goal) lo = mid; else hi = mid; }
    return hi;
  };
  let sf = find(p);
  if (b.dist !== "normal") for (let i = 0; i < 2 && isFinite(sf) && sf > 1; i++) {
    const at = { ...b, sf: Number(sf.toFixed(4)) }, r = riskOf(at);
    if (!r.exact) return sf;
    sf = find(p * estimate(at) / r.p);
  }
  factors.set(key, sf);
  return sf;
}

/* ---------- tests ---------- */
let job = null, act = null, sampled = null;       // job: beams still to test. act: the test being shown
function clearTests() {
  tests = { n: 0, failed: 0, history: [], lastFailure: null, next: Engine.sampler(beam, Math.random() * 2 ** 32), mark: 100 };
  job = act = sampled = null;
  note = "No beams tested yet. The risk shown is calculated; testing lets you check it.";
}
const point = () => { const [lo, hi] = Engine.interval(tests.failed, tests.n); return { n: tests.n, est: tests.failed / tests.n, lo, hi }; };
function one() {
  const b = tests.next();
  tests.n++;
  if (b.failed) { tests.failed++; tests.lastFailure = b; }
  if (tests.n === tests.mark) { tests.history.push(point()); tests.mark = Math.ceil(tests.mark * 1.1); }
  return b;
}
const describe = b => `demand ${whole(b.demand)} against capacity ${whole(b.capacity)} kN·m.`;
function tally() {
  const { est, lo, hi } = point();
  if (!tests.failed) return `No failures in ${beams(tests.n)}. That doesn't prove it's safe: the risk could still be as high as ${pct(hi)} (95% interval).`;
  return `${whole(tests.failed)} of ${beams(tests.n)} failed, or ${pct(est, 3)}. The 95% interval is ${pct(lo, 3)} to ${pct(hi, 3)}.`;
}
function run(count) {
  if (job) return;
  if (tests.n + count > MAX_TESTS) { note = `That would pass the limit of ${whole(MAX_TESTS)} beams. Press C to clear the tests.`; return; }
  if (count === 1) {
    const b = one();
    play(b);
    note = `${b.failed ? "It broke:" : "It held:"} ${describe(b)} ${tally()}`;
  } else {
    act = null;
    job = { goal: tests.n + count, from: tests.n };
    note = `Testing ${beams(count)}. Press Esc to stop.`;
  }
}
const play = b => { act = { beam: b, t: 0 }; };
function finish() { job = sampled = null; note = tally(); }

const ROLL = 1.05, FALL = 0.4;
/* One step of the animation, dt seconds long. Returns true while something moves. */
function animate(dt) {
  if (!act || act.done) return false;
  act.t += dt;
  const b = act.beam, r = Math.min(1, act.t / ROLL), at = -150 + 150 * (1 - (1 - r) ** 2);
  act.truck = at;
  act.ratio = (b.dead + b.live * Math.max(0, 1 - Math.abs(at) / 100)) / b.capacity;
  if (b.failed && act.broke === undefined && act.ratio >= 1) act.broke = act.t;
  const f = act.broke === undefined ? 0 : act.t - act.broke;
  act.left = Math.min(1, f / FALL) ** 2; act.right = Math.min(1, Math.max(0, f - 0.07) / FALL) ** 2;
  act.wet = Math.max(0, f - FALL);
  act.done = b.failed ? act.wet > 2 : r === 1;
  return !act.done;
}

/* ---------- guess ---------- */
let round = null;
const score = { right: 0, played: 0, streak: 0 };
const snap = (v, step) => Number((Math.round(v / step) * step).toFixed(4));
/* Two beams that differ enough to tell apart. In about half the rounds the one with the
   larger safety factor is the riskier one. */
function deal() {
  const trap = Math.random() < 0.5, some = (lo, hi, step) => snap(lo + Math.random() * (hi - lo), step);
  for (let i = 0; i < 400; i++) {
    const pair = [0, 1].map(() => ({ sf: some(1.3, 2.6, 0.1), fy: some(0.03, 0.2, 0.01), w: 0.1, p: some(0.1, 0.45, 0.05), dist: "normal" }));
    const [a, b] = pair.map(x => riskOf(x).p), gap = Math.abs(Math.log10(a / b));
    if (Math.min(a, b) < 1e-9 || gap < 0.7 || gap > 4 || pair[0].sf === pair[1].sf) continue;
    if ((pair[0].sf > pair[1].sf) === (a > b) === trap || i > 300) { round = { pair, risks: [a, b], pick: null }; return; }
  }
}
function guess(i) {
  if (round.pick !== null) return deal();
  round.pick = i;
  round.won = round.risks[i] < round.risks[1 - i];
  score.played++;
  if (round.won) { score.right++; score.streak++; } else score.streak = 0;
}

/* ---------- drawing ---------- */
const COLS = 76, ROWS = 22;               // the smallest terminal that fits
const windows = host.env("BRIDGE_OS") === "windows";
const depth = colorDepth(host.env, windows), sgr = sgrFor(depth);
const styled = host.tty && depth > 0;     // otherwise brackets mark what is selected
let ascii = /^(1|true)$/.test(host.env("BRIDGE_ASCII")) || host.env("TERM") === "linux";

function slider(f, x, y, w, share, color, active) {
  const at = Math.round(clamp(share, 0, 1) * (w - 1));
  f.put(x, y, "━".repeat(at), color); f.put(x + at + 1, y, "─".repeat(w - at - 1), "line");
  f.put(x + at, y, "●", active ? color + " bold" : color);
}
function choice(f, x, y, options, chosen) {
  for (const [label, on, hit] of options) {
    const text = on && !styled ? `[${label}]` : ` ${label} `;
    f.put(x, y, text, on ? "invert" : chosen ? "" : "muted");
    f.spot(x, y, text.length, 1, hit);
    x += text.length + 1;
  }
}

function drawControls(f, x, y, w) {
  const { p, exact } = riskOf(beam), words = riskText(p), big = !ascii && p >= TINY && bigWidth(words) <= w - 5;
  f.put(x, y, "Calculated risk", "muted");
  if (big) f.put(bigText(f, x, y + 1, words, "bold") + 1, y + 3, "fail", "muted");
  else f.put(f.put(x, y + 2, words, "bold") + 1, y + 2, "fail", "muted");
  f.put(x, y + 4, upper(oneIn(p)) + (exact ? "" : ", refining…"), "");
  y += 6;
  const label = (i, text) => { if (focus === i) f.put(x - 2, y, "›", "bold"); f.put(x, y, text, focus === i ? "bold" : ""); };
  label(0, "Start from");
  choice(f, x + w - 19, y, PRESETS.map(([k, name]) => [name, isPreset(k), () => preset(k)]), focus === 0);
  y++;
  FIELDS.forEach((s, i) => {
    y += i || f.h > 23 ? 1 : 0;
    label(i + 1, s.name);
    f.right(x + w, y, s.show(beam[s.key]), focus === i + 1 ? "bold" : "");
    slider(f, x, y + 1, w, (beam[s.key] - s.min) / (s.max - s.min), s.color, focus === i + 1);
    f.spot(x, y, w, 2, dx => { focus = i + 1; set(s, s.min + dx / (w - 1) * (s.max - s.min)); });
    y++;
  });
  y += f.h > 24 ? 2 : 1;
  label(5, "Inputs");
  choice(f, x + w - 19, y, ["normal", "lognormal"].map(d => [upper(d), beam.dist === d, () => shape(d)]), focus === 5);
  return y;
}

function drawGauge(f, x, y, w, ratio) {
  const right = `${String(Math.round(100 * ratio)).padStart(3)}% of strength`, bar = Math.max(10, w - 5 - right.length - 2), full = Math.round(bar / 1.5);
  f.put(x, y, "Load", "muted");
  for (let i = 0; i < bar; i++) {
    const on = i < ratio / 1.5 * bar;
    f.put(x + 5 + i, y, i === full ? "┃" : on ? "━" : "─", i === full ? "bold" : on ? ratio >= 1 ? "bad" : ratio > 0.85 ? "demand" : "go" : "line");
  }
  f.right(x + w, y, right, ratio >= 1 ? "bad bold" : "bold");
}

/* Where this beam sits between "all fail" and 1 in 100 million. */
function drawRuler(f, x, y, w) {
  const X = p => x + w - 1 - Math.round(clamp(-Math.log10(p || 1e-300), 0, 8) / 8 * (w - 1));
  f.put(x, y, "─".repeat(w), "line");
  for (let e = 0; e <= 8; e++) f.put(X(10 ** -e), y, "│", "line");
  f.put(x, y + 1, "1 in 100M", "muted"); f.right(x + w, y + 1, "all fail", "muted");
  if (w > 50) for (const e of [2, 4, 6]) f.center(X(10 ** -e), y + 1, "1 in " + short(10 ** e), "muted");
  for (const [k, name] of PRESETS) f.center(X(riskOf({ ...Engine.DESIGNS[k], dist: beam.dist }).p), y, k === "baseline" ? w > 58 ? " Baseline " : "Base" : name, "bold");
  const at = X(riskOf(beam).p);
  f.put(at, y - 1, "▼", "safety bold");
  const words = "this beam";
  if (at + 2 + words.length < x + w) f.put(at + 2, y - 1, words, "safety"); else f.right(at - 1, y - 1, words, "safety");
}

function drawBench(f, x, y, w, h) {
  const side = w >= 100 ? 36 : 32, left = w - side - 4;
  drawControls(f, x + left + 4, y, side);
  const ruler = h >= 24, textTop = y + h - (ruler ? 8 : 5), scene = textTop - y - 2;
  const load = act ? act.beam.live / 300 : 1, ratio = act ? act.ratio ?? 0 : sampled ?? 1 / beam.sf;
  drawGauge(f, x, y, left, ratio);
  const canvas = new Canvas(left, scene);
  drawBridge(canvas, { sf: beam.sf, sag: 13 * clamp(ratio, 0, 1.2), left: act?.left || 0, right: act?.right || 0, truck: act ? act.truck ?? -150 : 0, load, time: act?.wet || 0 });
  canvas.draw(f, x, y + 1, ascii);
  f.spot(x, y + 1, left, scene, () => run(1));
  const share = tests.n ? `, ${pct(tests.failed / tests.n, 3)}` : "";
  f.put(f.put(x, textTop, `${whole(tests.n)} tested  `, "bold"), textTop, `${whole(tests.failed)} broke${share}`, tests.failed ? "bad" : "muted");
  if (job) {
    const done = (tests.n - job.from) / (job.goal - job.from), bar = left;
    f.put(x, textTop + 1, "━".repeat(Math.round(done * bar)), "go"); f.put(x + Math.round(done * bar), textTop + 1, "─".repeat(bar - Math.round(done * bar)), "line");
    f.put(x, textTop + 2, note, "muted");
  } else f.wrap(x, textTop + 1, left, note, "", 4);
  if (ruler) drawRuler(f, x, y + h - 2, left);
}

/* A chart's plot area: a canvas with scales. y1 is the top. */
function plot(f, x, y, w, h, x0, x1, y1, y0 = 0) {
  const c = new Canvas(w, h);
  return { c, X: v => (v - x0) / (x1 - x0) * (c.w - 1), Y: v => clamp((1 - (v - y0) / (y1 - y0)) * (c.h - 1), -9, c.h + 9), show: () => c.draw(f, x, y, ascii) };
}

function drawCurves(f, x, y, w, h) {
  f.put(x, y, "Beams fail where the curves overlap", "bold");
  f.put(f.put(f.put(f.put(x, y + 1, "━ ", "demand"), y + 1, "demand  ", "muted"), y + 1, "━ ", "capacity"), y + 1, "capacity", "muted");
  const top = Math.ceil(Math.max(1250, beam.sf * MEAN * (1 + 3 * beam.fy)) / 250) * 250, lines = Engine.curves(beam), rows = h - 3;
  const n = w * 2, ms = Array.from({ length: n }, (_, i) => i / (n - 1) * top), d = ms.map(lines.demand), r = ms.map(lines.capacity);
  const g = plot(f, x, y + 2, w, rows, 0, top, Math.max(0.0105, ...d, ...r));
  ms.forEach((m, i) => { const both = Math.min(d[i], r[i]); for (let k = g.Y(both); both > 2e-5 && k < g.c.h; k += 1) g.c.dot(i, k, "bad"); });
  for (const [ys, color, mean] of [[d, "demand", MEAN], [r, "capacity", beam.sf * MEAN]]) {
    g.c.line(g.X(mean), g.Y(0), g.X(mean), g.Y(ys[Math.round(g.X(mean))] ?? 0), "muted", 2);
    g.c.path(ms.map((_, i) => [i, g.Y(ys[i])]), color);
  }
  g.show();
  const last = y + 2 + rows, tick = top > 2000 ? 1000 : 500;
  for (let m = 0; m <= top; m += tick) { const at = x + m / top * (w - 1), s = whole(m); f.put(clamp(at - s.length / 2, x, x + w - s.length), last, s, "muted"); }
  f.right(x + w, last, " kN·m", "muted");
}

function drawConvergence(f, x, y, w, h) {
  const { p } = riskOf(beam), pts = [...tests.history];
  if (tests.n >= 100 && pts.at(-1)?.n !== tests.n) pts.push(point());
  f.put(x, y, "Testing closes in on the true risk", "bold");
  f.put(f.put(f.put(f.put(x, y + 1, "━ ", "go"), y + 1, "tested  ", "muted"), y + 1, "┄ ", "muted"), y + 1, "calculated " + riskText(p), "muted");
  const raw = Math.max(p, TINY), ten = 10 ** Math.floor(Math.log10(raw) + 1e-9), gap = [1, 2, 5, 10].find(m => m * ten >= raw * 0.999) * ten;
  const labels = [0, 1, 2, 3, 4].map(i => i * gap).filter(v => v <= 1.0001), ymax = labels.at(-1), pad = Math.min(w >> 1, Math.max(...labels.map(v => pct(v).length)) + 1);
  const rows = h - 3, max = Math.max(1e6, tests.n), g = plot(f, x + pad, y + 2, w - pad, rows, 2, Math.log10(max), ymax);
  g.c.line(0, g.Y(p), g.c.w - 1, g.Y(p), "muted", 2);
  for (let i = 0; i < pts.length; i++) {
    const X = g.X(Math.log10(pts[i].n));
    for (let k = Math.max(0, g.Y(pts[i].hi)); k <= Math.min(g.c.h, g.Y(pts[i].lo)); k += 2) if ((Math.floor(X) & 1) === 0) g.c.dot(X, k, "line");
  }
  if (pts.length > 1) g.c.path(pts.map(q => [g.X(Math.log10(q.n)), g.Y(q.est)]), "go");
  g.show();
  let used = -1;
  for (const v of labels) { const row = y + 2 + Math.round((1 - v / ymax) * (rows - 1)); if (row !== used) f.right(x + pad - 1, row, pct(v), "muted"); used = row; }
  for (let n = 100; n <= max; n *= 10) { const s = short(n); f.put(clamp(x + pad + g.X(Math.log10(n)) / 2 - (n > 100 ? s.length / 2 : 0), x, x + w - s.length), y + 2 + rows, s, "muted"); }
  if (pts.length < 2) f.center(x + pad + (w - pad) / 2, y + 2 + Math.floor(rows / 3), "Press F to test 1,000 beams", "");
}

function drawCharts(f, x, y, w, h) {
  const half = Math.floor((w - 4) / 2), top = h - 6;
  drawCurves(f, x, y, half, top);
  drawConvergence(f, x + half + 4, y, w - half - 4, top);
  y += top + 1;
  f.put(f.put(x, y, "What the risk comes from  ", "bold"), y, "share of the uncertainty due to each input", "muted");
  const shares = Engine.form(beam).factors, bar = w - 22;
  INPUTS.forEach(([name, color], i) => {
    const n = Math.round(shares[i] * bar);
    f.put(x, y + 1 + i, name); f.put(x + 16, y + 1 + i, "━".repeat(n), color); f.put(x + 16 + n, y + 1 + i, "─".repeat(bar - n), "line");
    f.right(x + w, y + 1 + i, Math.round(100 * shares[i]) + "%", "bold");
  });
}

function drawFactor(f, x, y, w, h) {
  const goal = TARGETS[target], sf = factorFor(beam, goal), fits = sf <= 4, pairs = [["B", "B"], ["A", "A"]];
  f.put(x, y, "How strong does this beam need to be?", "bold");
  f.put(x, y + 2, "Let it fail once in  ", "");
  choice(f, x + 21, y + 2, TARGETS.map((t, i) => [short(Math.round(1 / t)), i === target, () => { target = i; }]), true);
  const answer = !isFinite(sf) ? "No safety factor up to 10 gets there" : sf <= 1 ? "Even a safety factor of 1 is enough" : `It needs a safety factor of ${(Math.ceil(sf * 100 - 1e-6) / 100).toFixed(2)}`;
  f.put(x, y + 4, answer, isFinite(sf) ? "go bold" : "bad bold");
  const limit = beam.dist === "normal" ? Engine.cdf(-1 / beam.fy) : 0;
  const why = !isFinite(sf) && limit > goal ? `More steel can't help: its strength varies by ${FIELDS[1].show(beam.fy)}, so the risk never drops below ${oneIn(limit).replace("about ", "")}. Reduce the variation instead.`
    : !isFinite(sf) ? "Reduce how much the inputs vary instead." : fits ? "Press Enter to use it. Steel is only one way: less variation lowers the factor you need." : "That is a lot of steel. Reducing how much the inputs vary would cost less of it.";
  const top = f.wrap(x, y + 5, w, why, "muted") + 1, rows = y + h - top - 2, pad = 10;
  const g = plot(f, x + pad, top, w - pad, rows, 1, 4, 0, -9);
  g.c.line(0, g.Y(Math.log10(goal)), g.c.w - 1, g.Y(Math.log10(goal)), "go", 2);
  const curve = (b, color, exact) => {
    const pts = [], n = b.dist === "normal" || !exact ? 60 : 12;
    for (let i = 0; i <= n; i++) { const s = 1 + 3 * i / n, p = exact ? riskOf({ ...b, sf: s }).p : estimate({ ...b, sf: s }) ?? 0; pts.push([g.X(s), g.Y(Math.max(-12, Math.log10(p || 1e-300)))]); }
    g.c.path(pts, color);
  };
  for (const [k] of pairs) curve({ ...Engine.DESIGNS[k], dist: beam.dist }, "line", false);
  curve(beam, "safety", false);
  const here = [g.X(beam.sf), g.Y(Math.max(-9, Math.log10(riskOf(beam).p || 1e-300)))];
  g.show();
  for (const e of [0, 2, 4, 6, 8]) { const row = top + Math.floor(g.Y(-e) / 4); f.right(x + pad - 1, row, e ? "1 in " + short(10 ** e) : "all fail", "muted"); }
  f.put(x + pad + Math.floor(here[0] / 2), top + Math.floor(here[1] / 4), "●", "safety bold");
  // Name each comparison curve where it leaves the chart, or at its right-hand end.
  for (const [k, name] of pairs) {
    let s = 4;
    while (s > 1.05 && (estimate({ ...Engine.DESIGNS[k], dist: beam.dist, sf: s }) ?? 0) < 3e-9) s -= 0.05;
    f.put(Math.min(x + w - 2, x + pad + g.X(s) / 2 + 1), top + Math.round(g.Y(Math.log10(estimate({ ...Engine.DESIGNS[k], dist: beam.dist, sf: s }))) / 4) - (s >= 4 ? 1 : 0), name, "bold");
  }
  for (const s of [1, 1.5, 2, 2.5, 3, 3.5, 4]) f.put(clamp(x + pad + g.X(s) / 2 - 1, x + pad, x + w - 3), top + rows, s.toFixed(1), "muted");
  f.put(f.put(x + pad, top + rows + 1, "Safety factor.  ", "muted"), top + rows + 1, "● this beam", "safety");
}

function drawGuess(f, x, y, w, h) {
  if (!round) deal();
  f.put(x, y, "Which beam is safer?", "bold");
  f.put(x, y + 1, "The bigger safety factor isn't always the answer.", "muted");
  if (score.played) f.right(x + w, y, `${score.right} of ${score.played} right, streak ${score.streak}`, "muted");
  const gap = 4, half = Math.floor((w - gap) / 2), done = round.pick !== null, best = round.risks[0] < round.risks[1] ? 0 : 1;
  round.pair.forEach((b, i) => {
    const cx = x + i * (half + gap), color = done ? i === best ? "go" : "bad" : "";
    f.put(cx, y + 3, `${ascii ? (i ? ">" : "<") : i ? "→" : "←"} Beam ${i + 1}`, "bold");
    f.put(cx, y + 4, "─".repeat(half), color || "line");
    [FIELDS[0], FIELDS[1], FIELDS[3]].forEach((s, j) => {
      f.put(cx, y + 5 + 2 * j, s.name); f.right(cx + half, y + 5 + 2 * j, s.show(b[s.key]), "bold");
      slider(f, cx, y + 6 + 2 * j, half, (b[s.key] - s.min) / (s.max - s.min), s.color);
    });
    if (done) f.put(cx, y + 12, `${riskText(round.risks[i])} fail, ${oneIn(round.risks[i])}`, color + " bold");
    f.spot(cx, y + 3, half, 9, () => guess(i));
  });
  if (!done) { f.put(x, y + 13, "Press ← or → to choose. Dead load varies by 10% in both.", "muted"); return; }
  const a = round.pair[best], b = round.pair[1 - best], times = whole(Number((round.risks[1 - best] / round.risks[best]).toPrecision(2)));
  const reason = a.sf < b.sf ? `It has the smaller safety factor, but ${a.fy < b.fy && a.p < b.p ? "its strength and load" : a.fy < b.fy ? "its strength" : "its load"} varies less, and that matters more here.`.replace("load varies", a.fy < b.fy && a.p < b.p ? "load vary" : "load varies")
    : "Its larger safety factor outweighs the difference in variation.";
  f.put(x, y + 14, round.won ? "Right." : "Not this time.", round.won ? "go bold" : "bad bold");
  const end = f.wrap(x, y + 15, w, `Beam ${best + 1} is ${times} times safer. ${reason}`, "");
  f.put(x, end + 1, "Press Enter for another pair, or B to put the safer beam on the bench.", "muted");
}

function drawSystem(f, x, y, w) {
  const env = host.env, dir = env("BRIDGE_DIR"), fetched = Number(env("BRIDGE_FETCHED")) || 0;
  const [cols, rows] = [f.w, f.h];
  const row = (name, value, more, style = "") => {
    f.put(x, y, name, "muted"); f.put(x + 16, y, value, style || "bold");
    y = more ? f.wrap(x + 16, y + 1, w - 16, more, "muted") + 1 : y + 2;
  };
  f.put(x, y, "What this app used on your computer", "bold");
  y += 2;
  row("System", env("BRIDGE_SYSTEM") || "Not reported", "");
  row("Runtime", host.name, fetched ? `Borrowed: a ${(fetched / 1e6).toFixed(1)} MB download, matched to its known SHA-256 checksum.` : env("BRIDGE_RUNTIME_PATH") ? `Already on your computer at ${env("BRIDGE_RUNTIME_PATH")}, so nothing was downloaded.` : "Started directly, without the launcher.");
  row("Terminal", `${cols} × ${rows}`, `${{ 0: "No colour", 4: "16 colours", 8: "256 colours", 24: "Full colour" }[depth]}, ${ascii ? "plain characters" : "braille dots"}. Press A to switch characters.`);
  if (dir) row("Working folder", dir, `${env("BRIDGE_RAM") ? "Held in memory, so it never touches the disk. " : ""}Deleted when you quit.`);
  row("Installed", "Nothing", "No packages, services, settings, shortcuts or PATH changes. The Python version of this project needs NumPy, SciPy and Matplotlib; this one doesn't.", "go bold");
  if (saved.length) row("Kept", saved.join(", "), "You saved this, so it stays.");
}
const saved = [];

const HINTS = [
  [["Space", "test 1"], ["F G H", "test 1K, 100K, 10M"], ["↑↓ ←→", "adjust"], ["R", "replay"], ["C", "clear"]],
  [["F G H", "test 1K, 100K, 10M"], ["C", "clear"]],
  [["←→", "target"], ["Enter", "use it"]],
  [["←→", "choose"], ["Enter", "next"]],
  [["A", "plain characters"]],
];
function render() {
  const [w, h] = size, f = new Frame(w, h);
  if (w < COLS || h < ROWS) {
    f.wrap(1, 0, Math.max(1, w - 2), `This needs a terminal of at least ${COLS} by ${ROWS} characters. Yours is ${w} by ${h}. Make the window bigger, or press Q to quit.`, "");
    return f;
  }
  const inner = Math.min(w - 4, 150), x = Math.floor((w - inner) / 2);
  f.put(x, 0, w >= 84 ? "Will this bridge fail?" : "Bridge", "bold");
  let at = x + inner - TABS.reduce((n, t) => n + t.length + 5, -1);
  TABS.forEach((name, i) => {
    const text = i === tab && !styled ? `[${i + 1} ${name}]` : ` ${i + 1} ${name} `;
    f.put(at, 0, text, i === tab ? "invert" : "muted");
    f.spot(at, 0, text.length, 1, () => go(i));
    at += text.length + 1;
  });
  f.put(x, 1, "─".repeat(inner), "line");
  [drawBench, drawCharts, drawFactor, drawGuess, drawSystem][tab](f, x, 2 + (h > 26 ? 1 : 0), inner, h - (h > 26 ? 5 : 3));
  let hx = x;
  if (flash) f.put(x, h - 1, flash.slice(0, inner), "go bold");
  else for (const [key, what] of [...HINTS[tab], ...(tab < 3 ? [["S", "save"]] : []), ["Q", "quit"]]) {
    if (hx + key.length + what.length + 3 > x + inner) continue;
    hx = f.put(f.put(hx, h - 1, key, "bold") + 1, h - 1, what, "muted") + 3;
  }
  return f;
}

/* ---------- actions ---------- */
let flash = "";
function change(next) { beam = { ...beam, ...next }; queue.length = 0; clearTests(); }
const set = (s, v) => { const to = snap(clamp(v, s.min, s.max), s.step); if (to !== beam[s.key]) change({ [s.key]: to }); };
const preset = k => change(Engine.DESIGNS[k]);
const shape = dist => { if (beam.dist !== dist) change({ dist }); };
function go(i) { tab = (i + TABS.length) % TABS.length; queue.length = 0; }
function adjust(by) {
  if (tab === 2) { target = clamp(target + Math.sign(by), 0, TARGETS.length - 1); return; }
  if (focus === 0) { const now = PRESETS.findIndex(([k]) => isPreset(k)); preset(PRESETS[now < 0 ? 1 : clamp(now + Math.sign(by), 0, 2)][0]); }
  else if (focus === 5) shape(by > 0 ? "lognormal" : "normal");
  else { const s = FIELDS[focus - 1]; set(s, beam[s.key] + by * s.step); }
}
const command = () => `--sf ${beam.sf} --fy ${digits(100 * beam.fy, 4)} --w ${digits(100 * beam.w, 4)} --p ${digits(100 * beam.p, 4)} --dist ${beam.dist}`;
function save() {
  if (job) return;
  const { p } = riskOf(beam), shares = Engine.form(beam).factors;
  const text = ["Will this bridge fail?", "",
    ...FIELDS.map(s => `${s.name}: ${s.show(beam[s.key])}`), `Inputs: ${beam.dist}`, "",
    `Calculated risk: ${riskText(p)}, ${oneIn(p)}`, ...INPUTS.map(([n], i) => `${n}, share of uncertainty: ${(100 * shares[i]).toFixed(1)}%`),
    `Tests: ${tests.n ? tally() : "none"}`, "", `Open this beam again: ${command()}`, "",
    "The values are illustrative. Don't use this to design a real structure.", ""].join("\n");
  for (let i = 1; i < 100; i++) {
    const name = i === 1 ? "bridge-result.txt" : `bridge-result-${i}.txt`, error = host.save(name, text);
    if (error === "EEXIST") continue;
    flash = error ? `Couldn't save here (${error})` : `Saved ${name} in the current folder. It stays after you quit.`;
    if (!error) saved.push(name);
    return;
  }
}

function key(k) {
  const had = flash;
  flash = "";
  if (k === "q" || k === "\x03" || k === "\x04") return quit(0);
  if (k === "esc") { if (job) finish(); else if (!had && act) act = null; return; }
  if (k >= "1" && k <= "5" && k.length === 1) return go(Number(k) - 1);
  if (k === "\t") return go(tab + 1);
  if (k === "backtab") return go(tab - 1);
  if (k === "a" && tab === 4) { ascii = !ascii; return; }
  if (k === "s" && tab < 3) return save();
  if (tab === 3) {
    if (k === "left" || k === "right") { if (round.pick === null) guess(k === "left" ? 0 : 1); }
    else if (k === "\r" || k === " ") { if (round.pick !== null) deal(); }
    else if (k === "b" && round.pick !== null) { change(round.pair[round.risks[0] < round.risks[1] ? 0 : 1]); go(0); }
    return;
  }
  if (tab === 4) return;
  if (k === "left" || k === "right") return adjust(k === "left" ? -1 : 1);
  if (k === "pgup" || k === "pgdn") return adjust(k === "pgdn" ? -10 : 10);
  if (tab === 2) { if (k === "\r") { const sf = factorFor(beam, TARGETS[target]); if (sf <= 4) { change({ sf: Math.ceil(sf * 100 - 1e-6) / 100 }); flash = `This beam now has a safety factor of ${beam.sf.toFixed(2)}`; } } return; }
  if (tab === 0 && k === "up") focus = Math.max(0, focus - 1);
  else if (tab === 0 && k === "down") focus = Math.min(5, focus + 1);
  else if (k === " " || k === "\r") { go(0); run(1); }
  else if (k === "f") run(1e3);
  else if (k === "g") run(1e5);
  else if (k === "h") run(1e7);
  else if (k === "c") clearTests();
  else if (k === "r") {
    if (tests.lastFailure && !job) { go(0); play(tests.lastFailure); note = `The last beam that broke: ${describe(tests.lastFailure)} ${tally()}`; }
    else if (!job) note = "No beam has broken yet, so there is nothing to replay.";
  }
}

/* ---------- input ---------- */
const NAMES = { A: "up", B: "down", C: "right", D: "left", Z: "backtab", "5~": "pgup", "6~": "pgdn" };
let pending = "", dragging = null;
function input(text) {
  if (closed) return;
  pending += text;
  while (pending) {
    let m;
    if ((m = /^\x1b\[<(\d+);(\d+);(\d+)([Mm])/.exec(pending))) mouse(Number(m[1]), m[2] - 1, m[3] - 1, m[4] === "M");
    else if ((m = /^\x1b(?:\[|O)([\d;]*[A-Za-z~])/.exec(pending))) { const name = NAMES[m[1].replace(/^1;\d+/, "")]; if (name) key(name); }
    else if (/^\x1b(\[[<\d;]*|O)$/.test(pending)) break;          // the rest is still to come
    else if (pending[0] === "\x1b") { m = ["\x1b"]; key("esc"); }
    else { m = [pending[0]]; key(pending[0] === "\n" ? "\r" : pending[0].toLowerCase()); }
    if (closed) return;
    pending = pending.slice(m[0].length);
  }
  wake();
}
function mouse(code, x, y, down) {
  if (code === 64 || code === 65) { if (tab === 0) adjust(code === 64 ? 1 : -1); return; }
  if (!down) { dragging = null; return; }
  if (code === 0) dragging = frame?.spots.findLast(s => x >= s.x && x < s.x + s.w && y >= s.y && y < s.y + s.h) || null;
  else if (code !== 32 || !dragging?.drag) return;
  if (dragging) { flash = ""; dragging.drag = dragging.h === 2; dragging.hit(clamp(x - dragging.x, 0, dragging.w - 1)); }
}

/* ---------- the loop. It sleeps unless something moves or there is work to do ---------- */
let size = host.size(), frame = null, shown = [], awake = false, closed = false, before = 0;
function paint() {
  frame = render();
  const rows = frame.rows(sgr, ascii);
  let out = "";
  rows.forEach((r, i) => { if (r !== shown[i]) out += `\x1b[${i + 1};1H${r}`; });
  shown = rows;
  if (out) host.write("\x1b[?2026h" + out + "\x1b[?2026l");
}
function wake() { if (!awake && !closed) { awake = true; before = Date.now(); host.later(0, tick); } }
function tick() {
  if (closed) return;
  const now = Date.now(), moving = animate(Math.min(0.05, (now - before) / 1000));
  before = now;
  if (job) {
    let last;
    while (tests.n < job.goal && Date.now() - now < 25) for (let i = 0; i < 200 && tests.n < job.goal; i++) last = one();
    sampled = last.demand / last.capacity;
    if (tests.n >= job.goal) finish();
  }
  paint();
  const solving = !moving && !job && queue.length > 0;
  if (moving || job) host.later(job ? 1 : 33, tick);
  // Wait a moment before slow work, so holding an arrow key stays smooth.
  else if (solving) host.later(60, () => { if (!closed && Date.now() - lastInput > 120) solveNext(); tick(); });
  else awake = false;
}
let lastInput = 0;
function quit(code) {
  if (closed) return;
  closed = true;
  host.write("\x1b[?1006l\x1b[?1002l\x1b[?25h\x1b[?1049l\x1b[0m");
  host.close();
  host.exit(code);
}

/* ---------- start ---------- */
const HELP = `Will this bridge fail? Test random beams and see how many break.

  --sf 1.6          safety factor, 1 to 4
  --fy 8            steel strength varies by, 2 to 30 (%)
  --w 10            dead load varies by, 2 to 30 (%)
  --p 25            live load varies by, 2 to 50 (%)
  --dist normal     normal or lognormal
  --design B        start from A, baseline or B
  --ascii           plain characters, for fonts without braille
  --snapshot 1      print one screen (1 to 5) and exit
  --size 100x30     size for --snapshot
  --check           test the maths on this computer and exit
  --help            show this`;

/* Known answers, so the launcher never starts the app on a runtime that gets them wrong. */
function check() {
  const near = (a, b) => Math.abs(a / b - 1) < 1e-6, D = Engine.DESIGNS;
  return near(Engine.failureProbability({ ...D.baseline, dist: "normal" }), 0.0017467618448900465)
    && near(Engine.failureProbability({ ...D.A, dist: "normal" }), 1.599889695597181e-6)
    && near(Engine.interval(1747, 1e6)[1], 0.0018308104866173736);
}

function start() {
  const args = host.args, options = {};
  for (let i = 0; i < args.length; i++) {
    const name = args[i].replace(/^--/, "");
    if (["help", "check", "ascii"].includes(name)) options[name] = true;
    else if (["sf", "fy", "w", "p", "dist", "design", "snapshot", "size"].includes(name) && args[i + 1] !== undefined) options[name] = args[++i];
    else throw new Error(`Unknown option or missing value: ${args[i]}`);
  }
  if (options.help) return HELP;
  if (options.check) { if (check()) return "ok"; throw new Error("This runtime gives wrong answers."); }
  if (options.ascii) ascii = true;
  if (options.design) {
    const k = { a: "A", b: "B", baseline: "baseline" }[options.design.toLowerCase()];
    if (!k) throw new Error("--design must be A, baseline or B");
    beam = { ...beam, ...Engine.DESIGNS[k] };
  }
  if (options.dist) { if (!/^(log)?normal$/.test(options.dist)) throw new Error("--dist must be normal or lognormal"); beam.dist = options.dist; }
  for (const s of FIELDS) if (options[s.key] !== undefined) {
    const v = Number(options[s.key]) / (s.key === "sf" ? 1 : 100);
    if (!(v >= s.min - 1e-9 && v <= s.max + 1e-9)) throw new Error(`--${s.key} must be between ${s.key === "sf" ? s.min : 100 * s.min} and ${s.key === "sf" ? s.max : 100 * s.max}`);
    beam[s.key] = v;
  }
  clearTests();
  if (options.snapshot || !host.tty) {
    const m = /^(\d+)x(\d+)$/.exec(options.size || "100x30");
    tab = Number(options.snapshot || 1) - 1;
    if (!m || !TABS[tab]) throw new Error("--snapshot takes 1 to 5, and --size looks like 100x30");
    size = [Number(m[1]), Number(m[2])];
    render();
    while (solveNext());
    return render().rows(host.tty ? sgr : () => "", ascii).map(r => r.trimEnd()).join("\n");
  }
  host.open(t => { lastInput = Date.now(); input(t); }, () => { size = host.size(); shown = []; host.write("\x1b[2J"); wake(); }, () => quit(0));
  host.write("\x1b[?1049h\x1b[?25l\x1b[?1002h\x1b[?1006h\x1b[2J");
  wake();
}
try {
  const text = start();
  if (text !== undefined) { host.write(text + "\n"); host.later(20, () => host.exit(0)); }
} catch (e) {
  if (awake) quit(1);
  host.write(`${e.message}\n`);
  host.later(20, () => host.exit(2));
}
