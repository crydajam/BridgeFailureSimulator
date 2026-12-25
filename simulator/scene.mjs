/* The bridge-testing bench: everything that never moves, drawn once with the kit.
   World units: x along the span, y toward the viewer, z up. The bench top is z = 0. */
import * as k from "./kit/iso-kit.mjs";
import * as G from "./kit/lathe.mjs";

export const WIDTH = 760, HEIGHT = 572;

/* Sizes shared with the moving parts (live.mjs). */
export const RIG = {
  half: 110,             // half span between the abutments
  y0: -38, y1: -6,       // deck edges
  road: 62,              // road surface at rest
  ledge: 24,             // top of the bearing ledge
  water: 5,
  gauge: { o: [0, -57, 140], r: 27, from: 215, to: -35, max: 1.5 },
  knobs: { y: 78, r: 8.4, h: 5.6, track: 12.4, xs: [-119, -82, -45, -8], from: 225, to: -45 },
  button: { x: 124, r: 10.5 },
  counter: { x: 21, w: 82, digits: 9 },
};
const BASE = { x: -196, y: -84, w: 392, d: 190, r: 12 }, BASE_H = 16, FOOT_H = 7;
const TALL = 172;

export const P = k.fitProjection(
  [...k.boxCorners(BASE, -BASE_H - FOOT_H, 0), [0, -66, TALL], [112, -66, 154]],
  WIDTH, HEIGHT, { pad: 20, azimuth: 58, elevation: 30 });

const at = (p) => k.iso(p, P);
const S = (paths, style) => k.solidSvg(paths, { tone: "mid", crease: "faint", ...style });
const L = (d, tone = "lo", more) => k.lineSvg(d, { tone, ...more });
const D = (points, size = 0.9, tone = "mid") => k.dotsSvg(points.map(at), { size, tone });
/* Colour: a material class redefines the kit's tone tokens for everything inside. */
const m = (name, ...parts) => `<g class="m-${name}">${parts.flat().join("")}</g>`;
const slab = (x, y, w, d, z, h, r = 1.5, style) => S(k.slabOf({ x, y, w, d, r }, z, h, P, r > 5 ? 8 : 4, Math.min(0.8, h / 4)), style);
const post = (x, y, r, z, h, style) => S(k.cylinder(x, y, r, z, h, P, 32), style);
const shape = (points, cls) => `<path class="${cls}" d="${k.pathOf(points.map(at), true)}"/>`;
const rad = (deg) => deg * Math.PI / 180;

/* Frame of the sloping console: x runs along it, v runs up the slope, a points out of it. */
const SLOPE = [[56, 25], [100, 9.4]];
const rise = [0, SLOPE[0][0] - SLOPE[1][0], SLOPE[0][1] - SLOPE[1][1]];
const UP = G.unit3(rise), OUT = G.unit3([0, -UP[2], UP[1]].map((v) => -v));
export const onSlope = (x, y = RIG.knobs.y) => {
  const t = (y - SLOPE[0][0]) / (SLOPE[1][0] - SLOPE[0][0]);
  return G.frameOf([x, y, SLOPE[0][1] + t * (SLOPE[1][1] - SLOPE[0][1])], OUT, [1, 0, 0], UP);
};

function bench() {
  const out = [`<path class="iso-halo" d="${k.haloOf(BASE, -BASE_H - FOOT_H, BASE_H, P)}"/>`];
  const feet = k.corners(BASE, 26).sort((a, b) => k.depthOf([...a, 0], P) - k.depthOf([...b, 0], P));
  for (const [x, y] of feet) out.push(m("steel", post(x, y, 13, -BASE_H - FOOT_H, 2.4), post(x, y, 9, -BASE_H - FOOT_H + 2.4, FOOT_H - 2.4)));
  const seam = L(k.sideSeam(BASE, -BASE_H + 4, P, 8), "faint") + L(k.sideSeam(BASE, -4, P, 8), "faint");
  out.push(m("enamel",
    S(k.slabOf(BASE, -BASE_H, BASE_H, P, 8, 2), { inner: seam }),
    L(k.planOutline(k.insetPlan(BASE, 6), 0, P), "faint"),
    L(k.corners(BASE, 14).map(([x, y]) => k.ring(x, y, 3.4, 0, P, 20)).join("")),
    D(k.corners(BASE, 14).map(([x, y]) => [x, y, 0]), 1.1)));
  // Three shallow tool drawers along the front, each with a brass pull and two card rivets.
  const front = BASE.y + BASE.d, onFront = (x, z) => [x, front, z];
  for (const x of [-150, -46, 58]) {
    const panel = k.pathOf(k.ringOf({ x, y: -13, w: 92, d: 10, r: 1.5 }, 4).map(([u, z]) => at(onFront(u, z))), true);
    const pull = G.frameOf([x + 46, front, -8], [0, 1, 0], [1, 0, 0], [0, 0, 1]);
    out.push(m("enamel", `<path class="iso-shade" data-shade="1" d="${panel}"/>`, L(panel, "mid"), D([onFront(x + 5, -8), onFront(x + 87, -8)], 1)));
    out.push(m("brass", S(G.disc(0, 1.2, 3.6, pull, P)), S(G.disc(1.2, 4, 2.3, pull, P))));
  }
  // A red drain tap and a name plate on the near end.
  const end = BASE.x + BASE.w;
  const plate = (u, v) => [end, u, v];
  out.push(m("brass", shape([plate(-46, -4.5), plate(-8, -4.5), plate(-8, -12), plate(-46, -12)], "ink-plate"),
    D([plate(-43.5, -8.2), plate(-10.5, -8.2)], 0.8),
    L([[-39, -15, -6.8], [-39, -20, -9.6]].map(([a, b, z]) => k.segment(plate(a, z), plate(b, z), P)).join(""), "mid", { free: true })));
  const tap = G.frameOf([end, 34, -8.4], [1, 0, 0], [0, 1, 0], [0, 0, 1]);
  out.push(m("steel", S(G.disc(0, 2, 5.4, tap, P))), m("red", S(G.disc(2, 7, 3.8, tap, P)), L(G.ribsOf(tap, 2, 7, 3.8, 16, P, { seams: true }), "lo")));
  return out;
}

function river() {
  const B = { x: -106, y: -52, w: 212, d: 56, r: 4 };
  const W = k.insetPlan(B, 4), z = RIG.water;
  const wave = (x, y, n) => L(k.pathOf(Array.from({ length: n * 6 + 1 }, (_, i) => at([x + i * 1.7, y + Math.sin(i / 6 * 2 * Math.PI) * 0.9, z]))), "hi", { free: true });
  const stones = [[-88, -42, 5], [-79, -46, 3.4], [84, -6, 5], [76, -3, 3.2], [92, -44, 4], [-92, -8, 3.6]];
  return [
    m("steel", slab(B.x, B.y, B.w, B.d, 0, z + 2, 4)),
    m("deep", `<path class="iso-top" d="${k.planOutline(W, z + 2, P, 6)}"/>`, L(k.planOutline(W, z + 2, P, 6), "mid")),
    m("water", `<path class="iso-top" d="${k.planOutline({ ...W, y: W.y + 1.4, d: W.d - 1.4 }, z, P, 6)}"/>`,
      wave(-70, -14, 3), wave(-30, -40, 4), wave(18, -10, 3), wave(40, -36, 3), wave(-6, -24, 2), wave(66, -20, 2), wave(-60, -32, 2)),
    m("stone", stones.sort((a, b) => k.depthOf([a[0], a[1], 0], P) - k.depthOf([b[0], b[1], 0], P)).map(([x, y, r]) => S(G.sphereOf([x, y, z], r * 0.8, P, { steps: 28 }), { tone: "lo" }))),
  ];
}

/* One bank: footing, coursed column, bearing ledge, road slab and rails. side = -1 left, 1 right. */
function abutment(side) {
  const { half, y0, y1, road, ledge } = RIG;
  const X = side < 0 ? -186 : half, w = 186 - half, y = y0 - 5, d = y1 - y0 + 10;
  const lx = side < 0 ? -half : half - 13;
  const column = { x: X, y, w, d, r: 1.5 }, foot = { x: X - 3 + (side < 0 ? 0 : -12), y: y - 4, w: w + 18, d: d + 8, r: 2 };
  const courses = [16, 25, 34, 43].map((z) => L(k.sideSeam(column, z, P, 4), "faint")).join("");
  const front = y + d, brick = [];
  for (let row = 0; row < 4; row++) for (let i = 0; i < 4; i++) {
    const bx = X + 9 + i * 18 + (row % 2) * 9;
    if (bx < X + w - 2) brick.push(k.segment([bx, front, 7 + row * 9 + (row ? 0 : 0)], [bx, front, 16 + row * 9], P));
  }
  const ledgeBlock = m("sand", slab(lx, y0 - 1, 13, y1 - y0 + 2, 7, ledge - 7));
  const col = m("sand", S(k.slabOf(column, 7, 50, P, 4, 0.8), { inner: courses + L(brick.join(""), "faint") }));
  // Yellow and black edge marking on the face beside the gap.
  const hx = side < 0 ? X + w - 9 : X, stripes = [];
  for (let i = 0; i < 5; i++) {
    const z = 10 + i * 9;
    stripes.push(shape([[hx, front, z], [hx + 9, front, z + 5], [hx + 9, front, z + 9.5], [hx, front, z + 4.5]], "hazard-ink"));
  }
  const hazard = shape([[hx, front, 8], [hx + 9, front, 8], [hx + 9, front, 56], [hx, front, 56]], "hazard") + stripes.join("");
  const slabX = side < 0 ? X - 3 : X, slabW = w + 3;
  const dashes = [];
  for (let i = 0; i < 4; i++) { const a = X + 6 + i * 18; dashes.push(shape([[a, -27, road], [a + 9, -27, road], [a + 9, -25, road], [a, -25, road]], "paint")); }
  const rail = (yy) => {
    const posts = [];
    for (let i = 0; i < 5; i++) posts.push(slab(slabX + 3 + i * (slabW - 9) / 4, yy, 3, 2.4, road, 6, 0.4));
    return m("rose", posts, slab(slabX, yy - 0.3, slabW, 3, road + 6, 3, 0.6));
  };
  return {
    far: [
      m("steel", slab(foot.x, foot.y, foot.w, foot.d, 0, 3, 2), D([[foot.x + 5, foot.y + foot.d - 4, 3], [foot.x + foot.w - 5, foot.y + foot.d - 4, 3], [foot.x + foot.w - 5, foot.y + 4, 3]], 1)),
      m("sand", slab(foot.x + 3, foot.y + 2, foot.w - 6, foot.d - 4, 3, 4, 1.5)),
      side < 0 ? col + hazard + ledgeBlock : ledgeBlock,
    ].join(""),
    near: (side < 0 ? "" : col + hazard) + m("road", slab(slabX, y0, slabW, y1 - y0, road - 5, 5, 0.8)) + dashes.join("") + rail(y0 + 0.4),
    rail: rail(y1 - 2.8),
  };
}

/* The load frame behind the bridge, with the gauge and the signal lamps. */
function frame() {
  const y = -66, out = [];
  for (const x of [-112, 112]) {
    out.push(m("steel", slab(x - 13, y - 11, 26, 22, 0, 4, 2.5), D([[x - 9, y + 7, 4], [x + 9, y + 7, 4], [x + 9, y - 7, 4]], 1.2)));
    out.push(m("steel", post(x, y, 8, 4, 4)));
    const F = G.frameOf([x, y, 0], [0, 0, 1], [1, 0, 0], [0, 1, 0]);
    const bands = [30, 60, 90].map((z) => L(G.arcOf(F, z, 5, P), "faint")).join("");
    out.push(m("steel", S(k.cylinder(x, y, 5, 8, 120, P, 32), { crease: "none", inner: bands })));
  }
  const beam = { x: -128, y: y - 7, w: 256, d: 14, r: 2 };
  const slots = [];
  for (const x of [-96, -76, -56, 48, 68, 88]) slots.push(k.pathOf(k.ringOf({ x, y: 124, w: 13, d: 6, r: 3 }, 5).map(([a, z]) => at([a, beam.y + beam.d, z + 6])), true));
  out.push(m("enamel", S(k.slabOf(beam, 121, 24, P, 4, 1), { inner: L(slots.join("")) })));
  out.push(m("deep", `<path class="iso-shade" data-shade="0" d="${slots.join("")}"/>`));
  for (const x of [-112, 112]) out.push(m("steel", S(k.cylinder(x, y, 7.5, 145, 3, P, 28)), m("brass", S(k.cylinder(x, y, 4.4, 148, 3, P, 6)))));
  return out;
}

function lamps() {
  const x = 82, y = -66, out = [m("steel", post(x, y, 6.5, 145, 2.5), post(x, y, 2, 147.5, 4))];
  [["green", "held"], ["amber", "busy"], ["red", "broke"]].forEach(([c, name], i) => {
    const z = 151.5 + i * 8, F = G.frameOf([x, y, z], [0, 0, 1], [1, 0, 0], [0, 1, 0]);
    const glow = at([x, y, z + 3.5]);
    out.push(`<g class="lamp m-${c}" data-lamp="${name}"><circle class="lamp-glow" cx="${glow[0].toFixed(1)}" cy="${glow[1].toFixed(1)}" r="20"/>${S(k.cylinder(x, y, 6, z, 7, P, 32), { inner: L([2.3, 4.6].map((s) => G.arcOf(F, s, 6, P)).join(""), "faint") })}</g>`);
    out.push(m("steel", post(x, y, 6.3, z + 7, 1)));
  });
  out.push(m("steel", post(x, y, 4, 175.5, 1.6)));
  return out;
}

export const GF = G.frameOf(RIG.gauge.o, [0, 1, 0], [1, 0, 0], [0, 0, 1]);
const GFACE = 9;
function gauge() {
  const { r, from, to, max } = RIG.gauge, out = [];
  const angle = (v) => rad(from + (to - from) * v / max);
  const spot = (v, radius) => G.pointOf(GF, GFACE, radius, angle(v));
  out.push(m("steel", S(G.disc(-2, 2, 14, GF, P))));
  out.push(m("brass", S(G.solidOf([[2, r + 1], [9, r + 1], [11, r - 1.4]], GF, P)), L(G.ribsOf(GF, 3.4, 7.6, r + 1, 72, P, { seams: true }), "lo")));
  const face = G.circleOf(GF, GFACE, r - 2.4, P, 96);
  out.push(m("ivory", `<path class="iso-top" d="${face}"/>`));
  const band = (a, b, cls) => {
    const steps = Array.from({ length: 25 }, (_, i) => a + (b - a) * i / 24);
    return shape([...steps.map((v) => spot(v, r - 2.4)), ...steps.reverse().map((v) => spot(v, r - 7))], cls);
  };
  out.push(band(0, 0.75, "zone-good"), band(0.75, 1, "zone-near"), band(1, max, "zone-bad"));
  const minor = [], major = [];
  for (let i = 0; i <= 30; i++) (i % 5 ? minor : major).push(k.pathOf([at(spot(i / 20, r - 2.4)), at(spot(i / 20, r - (i % 5 ? 5 : 6.5)))]));
  out.push(m("ivory", L(minor.join(""), "mid"), L(major.join(""), "hi"), L(face, "mid")));
  for (const v of [0, 0.5, 1, 1.5]) {
    const p = spot(v, r - 13);
    out.push(m("ivory", k.faceTextSvg(k.sideMatrix([p[0], p[1]], p[2] - 2, P, "left"), String(v * 100), { size: 6, tone: "hi", anchor: "middle" })));
  }
  return out;
}

function ruler() {
  const strip = { x: -100, y: 8, w: 200, d: 8, r: 1 };
  const t = k.topTicks(strip.x + 5, strip.x + strip.w - 5, 5, 5, strip.y, 1, [2.6, 5], P);
  return m("steel", S(k.slabOf(strip, 0, 1, P, 3), { crease: "none" }), L(t.minor, "mid"), L(t.major, "hi"));
}

/* Calibrated weights on the left, a power unit on the right, and trunking between them. */
function extras() {
  const out = [];
  out.push(m("enamel2", slab(-186, 8, 34, 34, 0, 3, 3)));
  const weight = (x, y, r, h, c) => m(c, S(k.cylinder(x, y, r, 3, h, P, 32, 0.6)), S(k.cylinder(x, y, r * 0.35, 3 + h, 2.4, P, 20)), S(k.cylinder(x, y, r * 0.5, 5.4 + h, 1.8, P, 20)));
  out.push(weight(-177, 17, 6, 10, "amber"), weight(-162, 18, 5, 7, "rose"), weight(-176, 32, 5, 7, "violet"), weight(-162, 32, 6.4, 11, "blue"));
  out.push(m("steel", slab(166, 44, 6, 20, 0, 4, 1), slab(148, 58, 24, 6, 0, 4, 1), D([[169, 61, 4], [154, 61, 4]], 0.9)));
  const box = { x: 156, y: 12, w: 32, d: 34, r: 2.5 };
  const vents = [0, 1, 2, 3, 4].map((i) => k.pathOf([[18 + i * 5, 6], [20.4 + i * 5, 6], [20.4 + i * 5, 16], [18 + i * 5, 16]].map(([y, z]) => at([box.x + box.w, y, z])), true)).join("");
  out.push(m("coral", S(k.slabOf(box, 0, 22, P, 4, 1), { inner: L(k.sideSeam(box, 19, P, 4), "faint") }), `<path class="iso-shade" data-shade="0" d="${vents}"/>`, L(vents, "mid")));
  out.push(m("console", slab(162, 18, 12, 9, 22, 1.2, 1.5)), m("green", slab(164, 20, 8, 5, 23.2, 1.6, 1)));
  out.push(m("steel", post(180, 38, 3.4, 22, 3), post(180, 21, 2.4, 22, 2)));
  return out;
}

const KNOB_COLOURS = ["blue", "violet", "rose", "amber"];
function console_() {
  const out = [], X0 = -146, X1 = 146;
  const F = G.frameOf([0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]);
  out.push(m("steel", slab(X0 - 4, 48, X1 - X0 + 8, 56, 0, 2, 3)));
  out.push(m("console", S(G.prismOf(F, [[52, 2], [102, 2], [102, 9], SLOPE[1], SLOPE[0], [52, 25]], X0, X1, P))));
  const lip = (x, y) => { const f = onSlope(x, y); return f.o; };
  out.push(m("console", L(k.pathOf([lip(X0 + 4, 59), lip(X1 - 4, 59), lip(X1 - 4, 97), lip(X0 + 4, 97)].map(at), true), "faint"),
    D([lip(X0 + 8, 62), lip(X1 - 8, 62), lip(X1 - 8, 94), lip(X0 + 8, 94)], 1)));
  RIG.knobs.xs.forEach((x, i) => {
    const K = onSlope(x), { r, h, track: tr, from, to } = RIG.knobs, ang = (t) => rad(from + (to - from) * t);
    const ticks = [], big = [];
    for (let j = 0; j <= 20; j++) (j % 5 ? ticks : big).push(k.pathOf([at(G.pointOf(K, 0, tr, ang(j / 20))), at(G.pointOf(K, 0, tr + (j % 5 ? 2.8 : 4), ang(j / 20)))]));
    const track = k.pathOf(Array.from({ length: 49 }, (_, j) => at(G.pointOf(K, 0, tr, ang(j / 48)))));
    out.push(m("console", L(ticks.join(""), "mid"), L(big.join(""), "hi")), m(KNOB_COLOURS[i], `<path class="knob-track" d="${track}"/><path class="knob-fill" data-fill="${i}"/>`));
    out.push(m("steel", S(G.disc(0, 1.2, r + 0.8, K, P))));
    out.push(m(KNOB_COLOURS[i], S(G.solidOf([[1.2, r], [h - 1, r], [h, r - 1.1]], K, P)), L(G.ribsOf(K, 1.2, h - 1, r, 40, P, { seams: true }), "lo"),
      L(G.circleOf(K, h, r - 2.8, P), "faint")));
  });
  // Drum counters: beams tested above, beams broken below.
  const { x, w, digits } = RIG.counter;
  [["tested", 66.5], ["broken", 81.5]].forEach(([name, y]) => {
    const box = (a, b, c, d) => [lip(x + a, y + b), lip(x + c, y + b), lip(x + c, y + d), lip(x + a, y + d)];
    out.push(m("steel", shape(box(-3, -2, w + 3, 12.5), "iso-top"), L(k.pathOf(box(-3, -2, w + 3, 12.5).map(at), true), "hi")));
    out.push(shape(box(-1, 0, w + 1, 10.5), "drum"));
    for (let i = 0; i < digits; i++) {
      const cell = w / digits, o = at(lip(x + (i + 0.5) * cell, y + 8.6)), e = at(lip(x + (i + 0.5) * cell + 1, y + 8.6)), up = at(lip(x + (i + 0.5) * cell, y + 7.6));
      const mat = [e[0] - o[0], e[1] - o[1], o[0] - up[0], o[1] - up[1], o[0], o[1]].map((v) => v.toFixed(3)).join(" ");
      out.push(`<text class="digit" data-count="${name}" transform="matrix(${mat})" font-size="9" text-anchor="middle">0</text>`);
      if (i) out.push(`<path class="drum-gap" d="${k.pathOf([at(lip(x + i * cell, y)), at(lip(x + i * cell, y + 10.5))])}"/>`);
    }
    const led = onSlope(x - 8.5, y + 5.2);
    out.push(m(name === "tested" ? "green" : "red", S(G.disc(0, 1.6, 2.4, led, P))));
  });
  const B = onSlope(RIG.button.x);
  out.push(m("amber", S(G.disc(0, 1.4, RIG.button.r + 5, B, P))), m("console", S(G.disc(1.4, 2.6, RIG.button.r + 1.8, B, P))));
  return out;
}

/* Invisible targets over the knobs and the button, a little larger than each part. */
function targets() {
  const disc = (F, r, more) => `<path class="hit" ${more} d="${k.pathOf([...G.hullOf([0, 8].flatMap((s) => Array.from({ length: 28 }, (_, i) => at(G.pointOf(F, s, r, i / 28 * 2 * Math.PI)))))], true)}"/>`;
  return RIG.knobs.xs.map((x, i) => disc(onSlope(x), RIG.knobs.track + 4, `data-knob="${i}"`)).join("") + disc(onSlope(RIG.button.x), RIG.button.r + 5, `data-button`);
}

const left = abutment(-1), right = abutment(1);
export const RAIL_LEFT = left.rail, RAIL_RIGHT = right.rail;
export const BACK = [bench(), frame(), lamps(), gauge()].flat().join("");
export const MIDDLE = [river(), left.far, left.near, right.far].flat().join("");
export const FRONT = [right.near].join("");
export const APRON = [ruler(), extras(), console_()].flat().join("");
export const TARGETS = targets();

export const DATA = {
  P, RIG, view: G.viewOf(P), light: G.lightOf(P),
  knobs: RIG.knobs.xs.map((x) => onSlope(x)), button: onSlope(RIG.button.x), gauge: { ...GF, face: GFACE + 0.6 },
};
