/* The bridge seen from the side, in dots. It moves like the browser version in simulator/live.mjs:
   s runs along the deck from midspan, and h is the height above the road. */
const HALF = 100, BANK = 26, ROAD = 62, WATER = 9;
const girderDepth = sf => 5 + 5.4 * sf;

/* pose: { sf, sag, left, right, truck, load, time }. left and right run from 0 (whole) to 1 (fallen). */
function drawBridge(canvas, pose) {
  const top = ROAD + 31, k = Math.min(canvas.w / (2 * (HALF + BANK)), canvas.h / top);
  const X = x => canvas.w / 2 + x * k, Y = z => canvas.h - 1 - z * k;
  const step = 0.45 / k;
  const fall = Math.asin((ROAD - WATER - 4 - girderDepth(pose.sf)) / HALF * 0.96);
  const on = (s, h) => {
    if (Math.abs(s) >= HALF) return [s, ROAD + h];
    const side = s < 0 ? -1 : 1, f = s < 0 ? pose.left : pose.right, phi = f * fall, along = HALF - Math.abs(s);
    const bend = pose.sag * (1 - (s / HALF) ** 2) * (1 - f);
    return [side * (HALF - along * Math.cos(phi) - h * Math.sin(phi)), ROAD - along * Math.sin(phi) + h * Math.cos(phi) - bend];
  };
  const fill = (s0, s1, h0, h1, color, skip = () => false) => {
    for (let s = s0; s <= s1; s += step) for (let h = h0; h <= h1; h += step) if (!skip(s, h)) { const [x, z] = on(s, h); canvas.dot(X(x), Y(z), color); }
  };

  // Banks, with courses of stone, and the water between them.
  const course = Math.max(9, 4 / k);
  for (let z = 0; z < ROAD - 4; z += step) for (let x = HALF; x <= HALF + BANK; x += step) {
    const row = Math.floor(z / course), joint = (x + (row % 2) * course) % (2 * course) < 1 / k;
    if (z % course < 1 / k || joint) continue;
    canvas.dot(X(x), Y(z), "stone"); canvas.dot(X(-x), Y(z), "stone");
  }
  const splash = Math.max(pose.left, pose.right) === 1 ? Math.exp(-pose.time * 1.6) : 0;
  for (let px = X(-HALF) + 1; px < X(HALF); px++) {
    const x = (px - canvas.w / 2) / k;
    const wave = 1.6 * Math.sin(x / 9) + splash * 9 * Math.cos(Math.abs(x) / 7 - pose.time * 9) * Math.exp(-Math.abs(x) / 60);
    canvas.dot(px, Y(WATER - 2 + wave), "water");
    if (Math.floor(px / 5) % 3 === 0) canvas.dot(px, Y(WATER - 7), "water");
  }

  // Girder with stiffeners, road, then railing. Near a break the ends part a little.
  const gap = pose.left || pose.right ? 1.5 : 0, depth = girderDepth(pose.sf);
  for (const [a, b] of [[-HALF, -gap], [gap, HALF]]) {
    fill(a, b, -4 - depth, -5, "capacity", (s, h) => h > -4 - depth + 1.5 / k && h < -5 - 1.2 / k && Math.abs(s) % 16 > 1 / k && depth * k > 4);
    fill(a, b, 6.5, 6.5, "dead");
    for (let s = Math.ceil(a / 20) * 20; s <= b; s += 20) fill(s, s, 0, 6, "dead");
  }
  for (const [a, b] of [[-HALF - BANK, -gap], [gap, HALF + BANK]]) fill(a, b, -3, 0, "road");

  // Truck: body height follows the size of the load.
  if (pose.truck === null) return;
  const [bx, bz] = on(pose.truck - 15, 0), [fx, fz] = on(pose.truck + 15, 0), tilt = Math.atan2(fz - bz, fx - bx);
  const ox = (bx + fx) / 2, oz = (bz + fz) / 2, C = Math.cos(tilt), N = Math.sin(tilt);
  const box = (x0, x1, z0, z1, color) => {
    for (let x = x0; x <= x1; x += step) for (let z = z0; z <= z1; z += step) canvas.dot(X(ox + x * C - z * N), Y(oz + x * N + z * C), color);
  };
  const roof = 8 + 17 * Math.min(1.5, Math.max(0.55, Math.cbrt(Math.max(0.1, pose.load))));
  box(-24, 8, 7, roof, "demand"); box(11, 24, 7, 13, "demand"); box(11, 20, 13, 21, "demand");
  for (const x of [-15, 16]) box(x - 3, x + 3, 1, 5.5, "demand");
}
