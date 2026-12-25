/* The page's behaviour: controls, tests and charts. build.mjs places it in one block after DATA
   (scene.mjs) and machine() (live.mjs); Engine (engine.js) is in the script block before it. */
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const NAMES = { A: "Design A", baseline: "Baseline", B: "Design B" }, COLORS = { A: "var(--a)", baseline: "var(--base)", B: "var(--b)" };
const MAX_TESTS = 1e8;

const plain = x => x.toLocaleString("en-US", { maximumFractionDigits: 20, useGrouping: false });
const digits = (x, d = 2) => plain(Number(x.toPrecision(d)));
const pct = (x, d = 2) => digits(100 * x, x > 0.99 && x < 1 ? 4 : d) + "%";
// A calculated risk is never exactly zero, even where floating point rounds it to 0.
const TINY = 1e-12, riskText = p => p < TINY ? "under 0.0000000001%" : pct(p);
const whole = x => Math.round(x).toLocaleString("en-US");
const oneIn = p => p < TINY ? "less than 1 in a trillion" : p > 0.1 ? `about ${Math.round(p * 100)} in 100` : `about 1 in ${whole(Number((1 / p).toPrecision(2)))}`;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

let beam = { ...Engine.DESIGNS.baseline, dist: "normal" };
let risk, reliability, lines, tests;

/* ---------- the machine ---------- */
const rig = machine(DATA), DEAD = 180, LIVE = 300, ROLL = 1.05, FALL = 0.4;
const KNOBS = ["sf", "fy", "w", "p"], range = KNOBS.map((k) => ["min", "max", "step"].map((a) => Number($("#" + k)[a])));
const shownValue = i => i ? 100 * beam[KNOBS[i]] : beam.sf, turnOf = i => (shownValue(i) - range[i][0]) / (range[i][1] - range[i][0]);
let act = null, frame = 0, before = 0;                  // act: the test being played
const now = { sf: 1.6, needle: 0, turns: [0, 0, 0, 0], press: 0, ratio: 0, truck: 0, left: 0, right: 0, wet: 0, load: 1 };
const lamp = name => { $("#machine").dataset.lamp = name; };

/* Moment at midspan with the truck at s, as a share of this beam's strength. */
const ratioAt = (b, s) => (b.dead + b.live * Math.max(0, 1 - Math.abs(s) / DATA.RIG.half)) / b.capacity;
const averageBeam = () => ({ dead: DEAD, live: LIVE, demand: DEAD + LIVE, capacity: beam.sf * (DEAD + LIVE), failed: false });

function pose(dt, still) {
  const ease = (from, to, seconds) => still || Math.abs(to - from) < 1e-3 ? to : from + (to - from) * (1 - Math.exp(-dt / seconds));
  now.sf = ease(now.sf, beam.sf, 0.09);
  now.turns = now.turns.map((t, i) => ease(t, turnOf(i), 0.07));
  now.press = ease(now.press, press ? 1 : 0, 0.05);
  const b = act?.beam || averageBeam();
  now.load = b.live / LIVE;
  let busy = false;
  if (act) {
    act.t = still ? 9 : act.t + dt;
    const r = Math.min(1, act.t / ROLL);
    now.truck = -150 + 150 * (1 - (1 - r) ** 2);
    now.ratio = ratioAt(b, now.truck);
    if (b.failed && act.broke === undefined && now.ratio >= 1) act.broke = still ? -9 : act.t;
    const f = act.broke === undefined ? 0 : act.t - act.broke;
    now.left = Math.min(1, f / FALL) ** 2; now.right = Math.min(1, Math.max(0, f - 0.07) / FALL) ** 2;
    now.wet = still ? 0 : Math.max(0, f - FALL) / 1.6;
    if (r === 1 || f > 0) lamp(b.failed ? "broke" : "held");
    busy = r < 1 || (b.failed && now.wet < 1);
  } else {
    now.truck = now.left = now.right = now.wet = 0;
    now.ratio = sampled ?? ratioAt(b, 0);
  }
  now.needle = ease(now.needle, now.ratio, 0.08);
  return busy || now.needle !== now.ratio || now.sf !== beam.sf || now.press !== (press ? 1 : 0) || now.turns.some((t, i) => t !== turnOf(i));
}
let press = false, sampled = null;
const drawn = {};
const put = (id, html) => { if (drawn[id] !== html) { drawn[id] = html; $("#" + id).innerHTML = html; } };
function drawMachine() {
  const p = { sf: now.sf, sag: 13 * clamp(now.ratio, 0, 1.2), left: now.left, right: now.right, truck: now.truck, load: now.load };
  const s = rig.span(p);
  put("girder", rig.ripples(now.wet) + rig.bearing(p, -1) + rig.bearing(p, 1) + s.girder);
  put("deck", s.deck); put("truck", rig.truck(p)); put("near", s.near);
  put("controls", rig.button(now.press) + now.turns.map((t, i) => `<path class="pointer" d="${rig.pointer(i, t)}"/>`).join(""));
  now.turns.forEach((t, i) => $(`[data-fill="${i}"]`).setAttribute("d", rig.fill(i, t)));
  if (!drawn.dial) { drawn.dial = document.createElementNS("http://www.w3.org/2000/svg", "g"); $("#girder").before(drawn.dial); }
  drawn.dial.innerHTML = rig.needle(now.needle);
  $("#readout").textContent = `load ${Math.round(100 * now.ratio)}% of strength` + (act ? act.broke === undefined ? "" : " · broke" : sampled === null ? " · average beam" : " · testing");
}
function wake() {
  if (frame) return;
  before = 0;
  frame = requestAnimationFrame(function tick(time) {
    const dt = before ? Math.min((time - before) / 1000, 1 / 30) : 1 / 60;
    before = time;
    const more = pose(dt, calm.matches);
    drawMachine();
    frame = more ? requestAnimationFrame(tick) : 0;
  });
}
function play(b) { act = { beam: b, t: 0 }; sampled = null; lamp("busy"); wake(); }
function rest(name = "none") { act = null; sampled = null; lamp(name); wake(); }
function count() {
  for (const [name, n] of [["tested", tests.n], ["broken", tests.failed]]) {
    const digits = $$(`[data-count=${name}]`), s = String(n);
    digits.forEach((d, i) => { const j = i - digits.length + s.length; d.textContent = j < 0 ? "0" : s[j]; d.toggleAttribute("data-on", j >= 0 && n > 0); });
  }
}

/* Knobs turn as you drag right or up; the button runs one test. */
for (const hit of $$(".hit[data-knob]")) {
  const i = Number(hit.dataset.knob), [lo, hi, step] = range[i];
  let from = null;
  hit.onpointerdown = e => { hit.setPointerCapture(e.pointerId); from = { x: e.clientX, y: e.clientY, v: shownValue(i) }; e.preventDefault(); };
  hit.onpointermove = e => {
    if (!from) return;
    const v = clamp(from.v + (e.clientX - from.x - e.clientY + from.y) / 180 * (hi - lo), lo, hi), snapped = Number((lo + Math.round((v - lo) / step) * step).toFixed(4));
    if (Math.abs(snapped - shownValue(i)) > 1e-6) { beam = { ...beam, [KNOBS[i]]: i ? snapped / 100 : snapped }; update(); }
  };
  hit.onpointerup = hit.onpointercancel = () => { from = null; };
}
const button = $(".hit[data-button]");
button.onpointerdown = () => { press = true; wake(); };
button.onpointerup = button.onpointerleave = button.onpointercancel = () => { press = false; wake(); };
button.onclick = () => run(1);

/* ---------- testing random beams ---------- */
let job = 0;
function clearTests() {
  cancelAnimationFrame(job); job = 0;
  tests = { n: 0, failed: 0, history: [], lastFailure: null, next: Engine.sampler(beam, Math.random() * 2 ** 32), mark: 100 };
  $("#verdict").textContent = "No beams tested yet. The risk shown is calculated; testing lets you check it.";
  rest();
}
const point = () => { const [lo, hi] = Engine.interval(tests.failed, tests.n); return { n: tests.n, k: tests.failed, est: tests.failed / tests.n, lo, hi }; };

function one() {
  const b = tests.next();
  tests.n++;
  if (b.failed) { tests.failed++; tests.lastFailure = b; }
  if (tests.n === tests.mark) { tests.history.push(point()); tests.mark = Math.ceil(tests.mark * 1.1); }
  return b;
}
const describe = b => `demand ${whole(b.demand)} against capacity ${whole(b.capacity)} kN·m.`;
function tally() {
  const { n, failed } = tests, { est, lo, hi } = point();
  if (!failed) return `No failures in ${whole(n)} ${n === 1 ? "beam" : "beams"}. That doesn't prove it's safe: the risk could still be as high as ${pct(hi)} (95% interval).`;
  return `${whole(failed)} of ${whole(n)} ${n === 1 ? "beam" : "beams"} failed, or ${pct(est, 3)}. The 95% interval is ${pct(lo, 3)} to ${pct(hi, 3)}.`;
}
function run(count) {
  if (job || tests.n + count > MAX_TESTS) return;
  if (count === 1) {
    const b = one();
    play(b);
    $("#verdict").textContent = `${b.failed ? "It broke:" : "It held:"} ${describe(b)} ${tally()}`;
    drawTests();
    return;
  }
  rest("busy");
  const goal = tests.n + count;
  $("#verdict").textContent = `Testing ${whole(count)} beams…`;
  let last;
  const step = () => {
    const stop = performance.now() + 14;
    while (tests.n < goal && performance.now() < stop) for (let i = 0; i < 2000 && tests.n < goal; i++) last = one();
    job = tests.n < goal ? requestAnimationFrame(step) : 0;
    if (job) { sampled = last.demand / last.capacity; wake(); }
    else { rest(); $("#verdict").textContent = tally(); }
    drawTests();
  };
  job = requestAnimationFrame(step);
  buttons();
}
function buttons() {
  for (const b of $$("[data-run]")) b.disabled = !!job || tests.n + Number(b.dataset.run) > MAX_TESTS;
  $("#replay").disabled = !!job || !tests.lastFailure;
  $("#clear").disabled = !tests.n;
}

/* ---------- charts ---------- */
const text = (x, y, s, anchor = "middle", more = "") => `<text x="${x}" y="${y}" text-anchor="${anchor}" ${more}>${s}</text>`;
const rule = (x1, y1, x2, y2, more = `stroke="var(--grid)"`) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" ${more}/>`;
const DASH = `stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="6 4"`;
const path = pts => pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");

const hover = {};   // chart id -> { xs: snap positions, html(i), y0, y1 }
function drawCurves() {
  const svg = $("#curves"), W = svg.clientWidth, H = 250, base = H - 26, topY = 10;
  const meanR = beam.sf * Engine.MEAN_DEMAND;
  const xmax = Math.ceil(Math.max(1250, meanR * (1 + 3 * beam.fy)) / 250) * 250, X = m => m / xmax * W;
  const ms = Array.from({ length: 601 }, (_, i) => i / 600 * xmax);
  const d = ms.map(lines.demand), r = ms.map(lines.capacity);
  // The floor keeps one vertical scale across the three designs, so spread is visible.
  const peak = Math.max(0.0105, ...d, ...r), Y = v => base - v / peak * (base - topY);
  const tick = xmax > 2000 ? 1000 : xmax > 1500 || W < 380 ? 500 : 250;
  let out = "";
  for (let m = 0; m <= xmax; m += tick) out += rule(X(m), base, X(m), base + 5, `stroke="var(--axis)"`) + text(X(m), H - 4, whole(m), m === 0 ? "start" : X(m) > W - 16 ? "end" : "middle");
  for (const [ys, c, mean, f] of [[d, "demand", Engine.MEAN_DEMAND, lines.demand], [r, "capacity", meanR, lines.capacity]]) {
    const pts = ms.map((m, i) => [X(m), Y(ys[i])]);
    out += `<path d="${path(pts)}V${base}H0Z" fill="var(--${c})" opacity=".22"/><path d="${path(pts)}" fill="none" stroke="var(--${c})" stroke-width="2" stroke-linejoin="round"/>`;
    out += rule(X(mean), base, X(mean), Y(f(mean)), DASH);
  }
  svg.innerHTML = out + rule(0, base, W, base, `stroke="var(--axis)"`) + `<line class="cross" y1="${topY}" y2="${base}" stroke="var(--ink)" visibility="hidden"/>`;
  svg.setAttribute("aria-label", `Demand averages 480 and capacity averages ${whole(meanR)} kilonewton metres. ${riskText(risk)} of beams fail.`);
  hover.curves = { xs: ms.map(X), html: i => `At ${whole(ms[i])} kN·m<br><b>${pct(lines.demandAbove(ms[i]))}</b> of loads demand more<br><b>${pct(lines.capacityBelow(ms[i]))}</b> of beams can carry less` };
}

function drawTests() {
  const svg = $("#converge"), W = svg.clientWidth, H = 250, base = H - 26, topY = 10;
  const raw = Math.max(risk, TINY), ten = 10 ** Math.floor(Math.log10(raw) + 1e-9);
  const gap = [1, 2, 5, 10].find(m => m * ten >= raw * 0.999) * ten;      // round tick spacing, at or above the risk
  const labels = [0, 1, 2, 3, 4].map(i => i * gap).filter(v => v <= 1.0001), ymax = labels.at(-1);
  const left = 14 + 7.6 * Math.max(...labels.map(v => pct(v).length)), wide = Math.min(left, W * 0.42);
  const nmax = Math.max(1e6, tests.n), X = n => wide + Math.log10(n / 100) / Math.log10(nmax / 100) * (W - wide - 8);
  const Y = v => base - v / ymax * (base - topY);
  let out = `<clipPath id="clip"><rect x="${wide}" y="${topY}" width="${W - wide}" height="${base - topY}"/></clipPath>`;
  for (const v of labels) out += rule(wide, Y(v), W, Y(v)) + text(wide - 8, Y(v) + 4, risk < TINY && v ? "" : pct(v), "end");
  for (let n = 100; n <= nmax; n *= 10) out += text(X(n), H - 4, n < 1e4 ? whole(n) : n < 1e6 ? n / 1e3 + "K" : n / 1e6 + "M", n === 100 ? "start" : X(n) > W - 24 ? "end" : "middle");
  const pts = [...tests.history];
  if (tests.n >= 100 && pts.at(-1)?.n !== tests.n) pts.push(point());
  if (pts.length > 1) out += `<path clip-path="url(#clip)" fill="var(--safety)" opacity=".2" d="${path([...pts.map(q => [X(q.n), Y(Math.min(q.hi, 2 * ymax))]), ...pts.map(q => [X(q.n), Y(Math.min(q.lo, 2 * ymax))]).reverse()])}Z"/>`;
  out += rule(wide, Y(risk), W, Y(risk), DASH);
  if (pts.length > 1) out += `<path clip-path="url(#clip)" fill="none" stroke="var(--safety)" stroke-width="2" stroke-linejoin="round" d="${path(pts.map(q => [X(q.n), Y(Math.min(q.est, 2 * ymax))]))}"/>`;
  else out += text((wide + W) / 2, 50, "Test 1,000 beams to start the line");
  const last = pts.at(-1);
  if (last && last.est <= ymax) out += `<circle cx="${X(last.n)}" cy="${Y(last.est)}" r="5" fill="var(--safety)" stroke="var(--bg)" stroke-width="2"/>`;
  svg.innerHTML = out + `<line class="cross" y1="${topY}" y2="${base}" stroke="var(--ink)" visibility="hidden"/>`;
  svg.setAttribute("aria-label", tests.n ? tally() : "No beams tested yet.");
  hover.converge = { xs: pts.map(q => X(q.n)), html: i => `After ${whole(pts[i].n)} beams<br><b>${pct(pts[i].est, 3)}</b> failed (${whole(pts[i].k)})<br><b>${pct(pts[i].lo)} to ${pct(pts[i].hi)}</b> 95% interval<br><b>${riskText(risk)}</b> calculated` };
  buttons();
  count();
  drawNumbers();
}

let marks = {};
function drawRuler() {
  const svg = $("#ruler"), W = svg.clientWidth, y = 42, pad = 14;
  const X = p => W - pad - clamp(-Math.log10(p || 1e-300), 0, 8) / 8 * (W - 2 * pad);
  let out = rule(pad, y, W - pad, y, `stroke="var(--axis)" stroke-width="2"`);
  const names = W < 420 ? { 0: "all fail", 2: "1 in 100", 5: "1 in 100K", 8: "1 in 100M" } : { 0: "all fail", 2: "1 in 100", 4: "1 in 10,000", 6: "1 in 1M", 8: "1 in 100M" };
  for (let e = 0; e <= 8; e++) {
    const x = X(10 ** -e);
    out += rule(x, y - 5, x, y + 5, `stroke="var(--axis)"`);
    if (names[e]) out += text(e === 8 ? 0 : e === 0 ? W : x, 102, names[e], e === 8 ? "start" : e === 0 ? "end" : "middle");
  }
  const tight = X(marks.B) - X(marks.baseline) < 48;
  for (const k in marks) out += `<circle cx="${X(marks[k])}" cy="${y}" r="7" fill="${COLORS[k]}" stroke="var(--bg)" stroke-width="2"><title>${NAMES[k]}: ${pct(marks[k])} fail</title></circle>` + (k === "baseline" ? text(X(marks[k]) + (tight ? 8 : 0), y - 18, "Baseline", tight ? "end" : "middle") : text(X(marks[k]), y - 18, k));
  const x = X(risk), side = x < 70 ? "start" : x > W - 70 ? "end" : "middle", at = side === "start" ? x - 7 : side === "end" ? x + 7 : x;
  out += `<path d="M${x} ${y + 10}l7 12h-14z" fill="var(--ink)"/>` + text(at, y + 38, risk < 1e-8 ? "This beam, off the scale" : "This beam", side, `style="fill:var(--ink);font-weight:600"`);
  svg.innerHTML = out;
  svg.setAttribute("aria-label", `This beam: ${oneIn(risk)}. ` + Object.keys(marks).map(k => `${NAMES[k]}: ${oneIn(marks[k])}`).join(". "));
}

const INPUTS = [["Steel strength", "capacity"], ["Dead load", "dead"], ["Live load", "demand"]];
function drawShares() {
  const svg = $("#shares"), W = svg.clientWidth, left = 112, span = W - left - 48;
  svg.innerHTML = INPUTS.map(([name, c], i) => {
    const y = 12 + i * 40, w = Math.max(1, reliability.factors[i] * span), r = Math.min(4, w);
    return text(0, y + 16, name, "start") + `<path d="M${left} ${y}h${w - r}q${r} 0 ${r} ${r}v${22 - 2 * r}q0 ${r} ${-r} ${r}h${r - w}z" fill="var(--${c})"/>`
      + text(left + w + 8, y + 16, Math.round(100 * reliability.factors[i]) + "%", "start", `style="fill:var(--ink);font-weight:600"`);
  }).join("") + rule(left, 4, left, 122, `stroke="var(--axis)"`);
  svg.setAttribute("aria-label", INPUTS.map(([n], i) => `${n} ${Math.round(100 * reliability.factors[i])}%`).join(", "));
}

function drawNumbers() {
  const t = tests.n ? point() : null;
  const rows = [
    ["Calculated failure probability", risk < TINY ? "under 0.000000000001" : digits(risk, 3)],
    ["Reliability index β" + (beam.dist === "normal" ? "" : " (first-order estimate)"), reliability.beta.toFixed(2)],
    ["Average demand", "480 kN·m"], ["Average capacity", whole(beam.sf * 480) + " kN·m"],
    ...INPUTS.map(([n], i) => [`${n}, share of uncertainty`, (100 * reliability.factors[i]).toFixed(1) + "%"]),
    ...Object.keys(marks).map(k => [`${NAMES[k]} failure probability`, digits(marks[k], 3)]),
    ["Beams tested", whole(tests.n)], ["Beams failed", whole(tests.failed)],
    ["Share that failed", t ? pct(t.est, 3) : "none tested"], ["95% interval", t ? `${pct(t.lo, 3)} to ${pct(t.hi, 3)}` : "none tested"],
  ];
  $("#numbers").innerHTML = rows.map(([a, b]) => `<tr><th scope="row">${a}</th><td>${b}</td></tr>`).join("");
}

/* Crosshair and tooltip, for pointer and arrow keys. */
for (const id of ["curves", "converge"]) {
  const svg = $("#" + id), tip = svg.nextElementSibling;
  let at = -1;
  const show = i => {
    const { xs, html } = hover[id], line = svg.querySelector(".cross");
    if (!xs.length) return hide();
    at = clamp(i, 0, xs.length - 1);
    line.setAttribute("x1", xs[at]); line.setAttribute("x2", xs[at]); line.setAttribute("visibility", "visible");
    tip.innerHTML = html(at); tip.hidden = false;
    const w = tip.offsetWidth, x = xs[at] + 12 + w > svg.clientWidth ? xs[at] - 12 - w : xs[at] + 12;
    tip.style.left = clamp(x, 0, Math.max(0, svg.clientWidth - w)) + "px";
  };
  const hide = () => { at = -1; tip.hidden = true; svg.querySelector(".cross")?.setAttribute("visibility", "hidden"); };
  const nearest = e => {
    const x = e.clientX - svg.getBoundingClientRect().left, { xs } = hover[id];
    let best = 0;
    xs.forEach((v, i) => { if (Math.abs(v - x) < Math.abs(xs[best] - x)) best = i; });
    show(best);
  };
  svg.addEventListener("pointermove", nearest);
  svg.addEventListener("pointerdown", nearest);
  svg.addEventListener("pointerleave", hide);
  svg.addEventListener("blur", hide);
  svg.addEventListener("keydown", e => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key], count = hover[id].xs.length;
    if (e.key === "Escape") hide();
    if (!step) return;
    e.preventDefault();
    show(at < 0 ? count >> 1 : at + step * Math.max(1, Math.round(count / 60)));
  });
  hover[id] = { xs: [], html: () => "" };
  svg.hideTip = hide;
}

/* ---------- controls ---------- */
const drawAll = () => { drawCurves(); drawTests(); drawRuler(); drawShares(); };
function update() {
  risk = Engine.failureProbability(beam);
  reliability = Engine.form(beam);
  lines = Engine.curves(beam);
  for (const k in Engine.DESIGNS) marks[k] = Engine.failureProbability({ ...Engine.DESIGNS[k], dist: beam.dist });
  KNOBS.forEach((k, i) => $("#" + k).style.setProperty("--t", 100 * turnOf(i) + "%"));
  $("#sf").value = beam.sf; $("#sf-out").textContent = beam.sf.toFixed(2);
  for (const k of ["fy", "w", "p"]) {
    $("#" + k).value = 100 * beam[k];
    $(`#${k}-out`).textContent = digits(100 * beam[k], 3) + "%";
    $("#" + k).setAttribute("aria-valuetext", digits(100 * beam[k], 3) + "%");
  }
  $(`[name=dist][value=${beam.dist}]`).checked = true;
  for (const b of $$("[data-preset]")) b.setAttribute("aria-pressed", Object.entries(Engine.DESIGNS[b.dataset.preset]).every(([k, v]) => Math.abs(beam[k] - v) < 1e-9));
  $("#pf").textContent = riskText(risk);
  $("#pf").style.fontSize = Math.min(52, 420 / riskText(risk).length) + "px";   // long numbers still fit
  $("#risk-key").textContent = "Calculated risk, " + riskText(risk);
  $("#odds").textContent = risk < TINY ? "Less than 1 in a trillion" : `${oneIn(risk)[0].toUpperCase() + oneIn(risk).slice(1)}, probability ${digits(risk)}`;
  for (const id of ["curves", "converge"]) $("#" + id).hideTip();
  clearTests();
  drawAll();
}
$("#sf").oninput = e => { beam = { ...beam, sf: Number(e.target.value) }; update(); };
for (const k of ["fy", "w", "p"]) $("#" + k).oninput = e => { beam = { ...beam, [k]: Number(e.target.value) / 100 }; update(); };
for (const r of $$("[name=dist]")) r.onchange = () => { beam = { ...beam, dist: r.value }; update(); };
for (const b of $$("[data-preset]")) b.onclick = () => { beam = { ...Engine.DESIGNS[b.dataset.preset], dist: beam.dist }; update(); };
for (const b of $$("[data-run]")) b.onclick = () => run(Number(b.dataset.run));
$("#replay").onclick = () => { play(tests.lastFailure); $("#verdict").textContent = `The last beam that broke: ${describe(tests.lastFailure)} ${tally()}`; };
$("#clear").onclick = () => { clearTests(); drawTests(); };

update();
let width = innerWidth;
addEventListener("resize", () => { if (innerWidth !== width) { width = innerWidth; drawAll(); } });
