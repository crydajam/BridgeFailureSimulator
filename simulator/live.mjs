/* The moving parts of the bench. Every solid here is a flat outline in the x-z plane given
   some width in y, so the girder, deck and truck can bend, break and tilt in true 3D.
   Runs in the page; the camera, the light and the sizes come from scene.mjs as DATA. */
export function machine(DATA) {
  const { P, RIG, view: V, light: LIGHT } = DATA;
  const a = P.azimuth * Math.PI / 180, e = P.elevation * Math.PI / 180, K = P.scale * Math.sqrt(1.6);
  const sinA = Math.sin(a), cosA = Math.cos(a), sinE = Math.sin(e), cosE = Math.cos(e);
  const iso = ([x, y, z]) => [P.origin[0] + (x * sinA - y * cosA) * K, P.origin[1] + ((x * cosA + y * sinA) * sinE - z * cosE) * K];
  const path = (pts, closed = true) => pts.map((p, i) => { const [x, y] = iso(p); return `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`; }).join("") + (closed ? "Z" : "");
  const BANDS = [0, 0.2, 0.42, 0.62];
  const toneOf = (n) => { const s = n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]; let t = 0; while (t < 4 && s >= BANDS[t]) t++; return t; };
  const m = (name, ...parts) => `<g class="m-${name}">${parts.flat().join("")}</g>`;
  const line = (d, tone = "lo") => `<path class="iso-line" data-tone="${tone}" d="${d}"/>`;
  const area = (pts, cls) => `<path class="${cls}" d="${path(pts)}"/>`;

  /* ring: [x, z] points, extruded from ya to yb (yb is the side facing the viewer). */
  function prism(ring, ya, yb, inner = "") {
    let turn = 0;
    ring.forEach(([x, z], i) => { const [u, w] = ring[(i + 1) % ring.length]; turn += x * w - u * z; });
    const r = turn < 0 ? [...ring].reverse() : ring, n = r.length;
    const near = r.map(([x, z]) => [x, yb, z]), far = r.map(([x, z]) => [x, ya, z]);
    const tones = ["", "", "", "", ""], seen = [];
    let edge = "", crease = "";
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, dx = r[j][0] - r[i][0], dz = r[j][1] - r[i][1], len = Math.hypot(dx, dz) || 1, N = [dz / len, 0, -dx / len];
      seen.push(N[0] * V[0] + N[2] * V[2] > 1e-6);
      if (seen[i]) tones[toneOf(N)] += path([near[i], near[j], far[j], far[i]]);
      edge += path(seen[i] ? [far[i], far[j]] : [near[i], near[j]], false);
      if (seen[i]) crease += path([near[i], near[j]], false);
    }
    for (let i = 0; i < n; i++) {
      const h = (i + n - 1) % n;
      if (seen[i] !== seen[h]) edge += path([near[i], far[i]], false);
      else if (seen[i]) {
        const p = r[h], q = r[i], s = r[(i + 1) % n], u = [q[0] - p[0], q[1] - p[1]], w = [s[0] - q[0], s[1] - q[1]];
        if ((u[0] * w[0] + u[1] * w[1]) / (Math.hypot(...u) * Math.hypot(...w) || 1) < 0.94) crease += path([near[i], far[i]], false);
      }
    }
    tones[toneOf([0, 1, 0])] += path(near);
    return `<g class="iso-solid">${tones.map((d, t) => d && `<path class="${t === 4 ? "iso-top" : "iso-shade"}" data-shade="${t}" d="${d}"/>`).join("")}${line(crease, "faint")}${inner}<path class="iso-line iso-edge" data-tone="mid" d="${edge}"/></g>`;
  }
  const box = (x0, x1, z0, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  const wheel = (cx, cz, r, n = 22) => Array.from({ length: n }, (_, i) => [cx + r * Math.cos(i / n * 2 * Math.PI), cz + r * Math.sin(i / n * 2 * Math.PI)]);

  /* pose: { sf, sag, left, right, truck, load }. left and right are 0 (whole) to 1 (fallen). */
  const { half, y0, y1, road, ledge, water } = RIG, mid = (y0 + y1) / 2, DECK = 4;
  const G0 = y1 - 11, G1 = y1 + 1.5, W0 = y1 - 5, W1 = y1 - 2.6;      // near girder: flange and web edges
  const depthOf = (sf) => 5 + 5.4 * sf;
  const fallOf = (sf) => Math.asin((road - water - DECK - depthOf(sf)) / half * 0.96);
  /* A point s along the deck and h above the road, on the bent or broken span. */
  function on(pose, s, h) {
    const side = s < 0 ? -1 : 1, f = s < 0 ? pose.left : pose.right;
    if (Math.abs(s) >= half) return [s, road + h];
    const phi = f * fallOf(pose.sf), along = half - Math.abs(s), bend = pose.sag * (1 - (s / half) ** 2) * (1 - f);
    return [side * (half - along * Math.cos(phi) - h * Math.sin(phi)), road - along * Math.sin(phi) + h * Math.cos(phi) - bend];
  }
  function strip(pose, s0, s1, h0, h1, ragged = 0) {
    const n = Math.max(2, Math.ceil(Math.abs(s1 - s0) / 11)), top = [], low = [];
    for (let i = 0; i <= n; i++) { const s = s0 + (s1 - s0) * i / n; top.push(on(pose, s, h1)); low.push(on(pose, s, h0)); }
    const tear = ragged ? [0.68, 0.36].map((t, i) => on(pose, s1 + ragged * (i ? -1 : 1), h0 + (h1 - h0) * t)) : [];
    return [...top, ...tear, ...low.reverse()];
  }

  function span(pose) {
    const broken = pose.left > 0 || pose.right > 0, depth = depthOf(pose.sf), out = { girder: "", deck: "", near: "" };
    const parts = broken ? [[-half, -1.2, -1], [half, 1.2, 1]] : [[-half, half, 0]];
    for (const [a0, b0, side] of parts) {
      const rag = side * 2.2, piece = (h0, h1, ya, yb, inner = "") => prism(strip(pose, a0, b0, h0, h1, rag), ya, yb, inner);
      const top = -DECK, foot = top - depth;
      let ribs = "";
      const lo = Math.min(a0, b0), hi = Math.max(a0, b0);
      for (let s = -96; s <= 96; s += 16) if (s > lo + 3 && s < hi - 3) ribs += path([on(pose, s, foot + 2.4), on(pose, s, top - 2.4)].map(([x, z]) => [x, W1, z]), false);
      out.girder += m("violet",
        piece(foot, foot + 2.4, G0, G1),
        piece(foot + 2.4, top - 2.4, W0, W1, line(ribs, "mid")),
        piece(top - 2.4, top, G0, G1));
      const bolts = [];
      for (let s = -100; s <= 100; s += 10) if (s > lo + 2 && s < hi - 2) { const [x, z] = on(pose, s, foot + 1.2), q = iso([x, G1, z]); bolts.push(`<circle cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r=".9"/>`); }
      out.girder += `<g class="m-violet"><g class="iso-dots" data-tone="hi">${bolts.join("")}</g></g>`;
      out.deck += m("road", piece(-DECK, 0, y0, y1));
      for (let s = -103; s < 100; s += 18) if (s > lo && s + 9 < hi) {
        const [p, q] = [on(pose, s, 0), on(pose, s + 9, 0)];
        out.deck += area([[p[0], -27, p[1]], [q[0], -27, q[1]], [q[0], -25, q[1]], [p[0], -25, p[1]]], "paint");
      }
      for (const [key, y] of [["deck", y0 + 0.4], ["near", y1 - 2.8]]) {
        let posts = "";
        for (let s = -100; s <= 100; s += 20) if (s > lo + 1 && s < hi - 2) posts += prism(strip(pose, s - 1.5, s + 1.5, 0, 6), y, y + 2.4);
        out[key] += m("rose", posts, prism(strip(pose, a0, b0, 6, 9, side * 1.2), y - 0.3, y + 2.7));
      }
    }
    return out;
  }

  /* Steel jacks hold the girder at road level whatever its depth. */
  function bearing(pose, side) {
    const x = side * (half - 6.5), top = road - DECK - depthOf(pose.sf);
    return m("steel", prism(box(x - 5.5, x + 5.5, ledge, ledge + 1.8), y0 + 3, G1), prism(box(x - 3, x + 3, ledge + 1.8, top - 5), y0 + 6, G1 - 2))
      + m("brass", prism(wheel(x, top - 2.5, 2.5, 18), y0 + 4, G1 - 1));
  }

  function truck(pose) {
    const back = pose.truck - 15, front = pose.truck + 15;
    const pb = on(pose, back, 0), pf = on(pose, front, 0);
    const tilt = Math.atan2(pf[1] - pb[1], pf[0] - pb[0]), c = Math.cos(tilt), n = Math.sin(tilt);
    const o = [(pb[0] + pf[0]) / 2, (pb[1] + pf[1]) / 2];
    const T = (ring) => ring.map(([x, z]) => [o[0] + x * c - z * n, o[1] + x * n + z * c]);
    const solid = (ring, ya, yb, inner) => prism(T(ring), ya, yb, inner);
    const side = (ring, y) => T(ring).map(([x, z]) => [x, y, z]);
    const nose = (x0, z0, x1, z1, ya, yb) => { const [[p, q], [r, s]] = T([[x0, z0], [x1, z1]]); return [[p, ya, q], [p, yb, q], [r, yb, s], [r, ya, s]]; };
    const A = -32, B = -12, bodyTop = 8 + 17 * Math.min(1.5, Math.max(0.55, Math.cbrt(Math.max(0.1, pose.load))));
    const seams = [-17, -10, -3, 4].map((x) => path(side([[x, 8], [x, bodyTop]], B), false)).join("");
    const wheels = (y, h, face) => [-16, -8.5, 15].map((x) => m("tyre", solid(wheel(x, 4.2, 4.2), y, y + h)) + (face ? m("steel", solid(wheel(x, 4.2, 1.9, 16), y + h, y + h + 0.5)) : "")).join("");
    return wheels(A + 0.6, 3) +
      m("tyre", solid(box(-24, 24, 5, 8), A + 2.5, B - 2.5)) +
      wheels(B - 3.2, 3.2, true) +
      m("amber", solid(box(-24, 9, 8, bodyTop), A, B, line(seams, "faint"))) +
      area(side([[-24, 12.4], [9, 12.4], [9, 15], [-24, 15]], B), "stripe") +
      m("tyre", solid(box(9, 10.2, 12, 27), A + 2, A + 3.6)) +
      m("amber", solid([[10.4, 6], [24.4, 6], [24.4, 14], [21, 23], [10.4, 23]], A + 0.6, B - 0.6)) +
      area(side([[13, 15], [22, 15], [19.8, 21], [13, 21]], B - 0.6), "glass") +
      area(nose(24.2, 14.6, 21.3, 22, A + 2.6, B - 2.6), "glass") +
      line(path(side([[12, 7], [12, 21.6]], B - 0.6), false) + path(side([[14, 12.6], [16.4, 12.6]], B - 0.6), false), "mid") +
      m("steel", solid(box(24.4, 26, 4.6, 8), A + 0.6, B - 0.6)) +
      area(nose(24.5, 9.4, 24.5, 11.6, A + 2, A + 5), "lampface") + area(nose(24.5, 9.4, 24.5, 11.6, B - 5, B - 2), "lampface");
  }

  /* Rings on the water where the span came down; t runs 0 to 1 and they fade as they grow. */
  function ripples(t) {
    if (t <= 0 || t >= 1) return "";
    return [0, 0.18, 0.36].map((d) => {
      const u = (t - d) / (1 - d);
      if (u <= 0) return "";
      const pts = Array.from({ length: 48 }, (_, i) => { const q = i / 48 * 2 * Math.PI; return [Math.min(100, 12 + 70 * u) * Math.cos(q), Math.max(-45, Math.min(-1, mid + (8 + 40 * u) * Math.sin(q))), water]; });
      return `<path class="ripple" style="opacity:${(Math.min(1, u * 6) * (1 - u) ** 1.5).toFixed(3)}" d="${path(pts)}"/>`;
    }).join("");
  }

  const spot = (F, s, r, deg) => { const c = r * Math.cos(deg * Math.PI / 180), n = r * Math.sin(deg * Math.PI / 180); return [0, 1, 2].map((i) => F.o[i] + F.a[i] * s + F.u[i] * c + F.v[i] * n); };
  const disc = (F, s, r) => Array.from({ length: 40 }, (_, i) => spot(F, s, r, i * 9));

  /* The needle reads load as a share of strength, and stops at the end of the scale. */
  function needle(ratio) {
    const { r, from, to, max } = RIG.gauge, g = DATA.gauge, deg = from + (to - from) * Math.min(max * 1.03, Math.max(0, ratio)) / max;
    return `<path class="needle" d="${path([spot(g, g.face, r - 5, deg), spot(g, g.face, 1.9, deg + 90), spot(g, g.face, 7, deg + 180), spot(g, g.face, 1.9, deg - 90)])}"/>` +
      m("brass", `<path class="iso-top" d="${path(disc(g, g.face, 3))}"/>`, line(path(disc(g, g.face, 3)), "hi"));
  }
  /* Knob i turned to t (0 to 1): its pointer, and the coloured arc from zero. */
  const knobAngle = (t) => RIG.knobs.from + (RIG.knobs.to - RIG.knobs.from) * t;
  const pointer = (i, t) => { const F = DATA.knobs[i], { r, h } = RIG.knobs, d = knobAngle(t); return path([spot(F, h, r - 1.4, d), spot(F, h, 1.5, d + 90), spot(F, h, 1.5, d - 90)]); };
  const fill = (i, t) => path(Array.from({ length: 2 + Math.ceil(48 * t) }, (_, j, all) => spot(DATA.knobs[i], 0, RIG.knobs.track, knobAngle(t * j / (1 + Math.ceil(48 * t))))), false);
  /* The green button, pressed in by p (0 to 1). */
  function button(p) {
    const F = DATA.button, r = RIG.button.r, top = 8 - 4.4 * p, hull = [];
    const low = disc(F, 2.6, r), high = disc(F, top, r);
    // The visible wall is the sweep between the two rims, so stack a few discs and outline the ends.
    for (let i = 0; i < 40; i++) { const j = (i + 1) % 40; hull.push(path([low[i], low[j], high[j], high[i]])); }
    return m("green", `<path class="iso-shade" data-shade="1" d="${path(low)}"/>`, hull.map((d) => `<path class="iso-shade" data-shade="1" d="${d}"/>`), `<path class="iso-top" d="${path(high)}"/>`, line(path(high), "mid"), line(path(disc(F, top, r - 2.4)), "faint"));
  }
  return { span, bearing, truck, ripples, needle, pointer, fill, button, iso };
}
