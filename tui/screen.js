/* Drawing: colours that suit the terminal, a frame of character cells, and a dot canvas.
   Only rows that changed since the last frame are sent. */
const COLORS = {        // mid tones, readable on both dark and light terminals
  capacity: "#8b6ff5", demand: "#d99211", dead: "#d94f93", safety: "#3b86ea", go: "#2fa05c",
  bad: "#e5484d", water: "#3fa7d6", stone: "#a58f63", road: "#7f8794", muted: "#8a8d94", line: "#6b6e76",
};
const ANSI16 = { capacity: 35, demand: 33, dead: 95, safety: 34, go: 32, bad: 31, water: 36, stone: 33, road: 90, muted: 90, line: 90 };

function colorDepth(env, windows) {
  if (env("NO_COLOR") || env("TERM") === "dumb") return 0;
  if (windows || env("WT_SESSION") || /truecolor|24bit/.test(env("COLORTERM"))) return 24;
  return /256/.test(env("TERM")) ? 8 : 4;
}
/* Style names are space-separated, such as "demand bold". Unknown names are an error, so typos show up. */
function sgrFor(depth) {
  const cache = { "": "\x1b[0m" };
  return style => cache[style] ??= "\x1b[0" + style.split(" ").map(s => {
    if (s === "bold") return ";1";
    if (s === "invert") return ";7";
    if (!COLORS[s]) throw new Error("no such style: " + s);
    if (!depth) return "";
    if (depth === 4) return ";" + ANSI16[s];
    const [r, g, b] = [1, 3, 5].map(i => parseInt(COLORS[s].slice(i, i + 2), 16));
    if (depth === 24) return `;38;2;${r};${g};${b}`;
    const six = v => v < 48 ? 0 : v < 115 ? 1 : Math.floor((v - 35) / 40);
    return ";38;5;" + (Math.max(r, g, b) - Math.min(r, g, b) < 14 ? 232 + Math.round((r - 8) / 10) : 16 + 36 * six(r) + 6 * six(g) + six(b));
  }).join("") + "m";
}

const PLAIN = { "━": "=", "─": "-", "│": "|", "┃": "|", "●": "o", "▼": "v", "›": ">", "·": "-", "×": "x", "→": ">", "←": "<", "↑": "^", "↓": "v", "≈": "~", "β": "beta", "…": "...", "█": "#", "▀": "#", "▄": "#", "┄": "-", "■": "#" };

class Frame {
  constructor(w, h) {
    this.w = w; this.h = h;
    this.ch = new Array(w * h).fill(" "); this.st = new Array(w * h).fill("");
    this.spots = [];                     // clickable areas: { x, y, w, h, hit(dx, dy) }
  }
  put(x, y, text, style = "") {
    x = Math.round(x); y = Math.round(y);
    if (y < 0 || y >= this.h) return x;
    for (const c of text) { if (x >= 0 && x < this.w) { this.ch[y * this.w + x] = c; this.st[y * this.w + x] = style; } x++; }
    return x;
  }
  right(x, y, text, style) { this.put(x - text.length, y, text, style); }
  center(x, y, text, style) { this.put(x - text.length / 2, y, text, style); }
  /* Wrapped text. Returns the row after the last one used. */
  wrap(x, y, w, text, style, rows = 99) {
    let row = "";
    const out = [];
    for (const word of text.split(" ")) {
      if (row && row.length + 1 + word.length > w) { out.push(row); row = word; } else row += (row ? " " : "") + word;
    }
    out.push(row);
    out.slice(0, rows).forEach((r, i) => this.put(x, y + i, r, style));
    return y + Math.min(rows, out.length);
  }
  spot(x, y, w, h, hit) { this.spots.push({ x, y, w, h, hit }); }
  rows(sgr, ascii) {
    return Array.from({ length: this.h }, (_, y) => {
      let out = "", last = "";
      for (let x = 0; x < this.w; x++) {
        const i = y * this.w + x, st = this.st[i];
        let c = this.ch[i];
        if (ascii && c > "~") c = (PLAIN[c] || "?")[0];
        if (st !== last) { out += sgr(st); last = st; }
        out += c;
      }
      return out + (last ? sgr("") : "");
    });
  }
}

/* A canvas of dots, 2 wide and 4 high per character, drawn with braille. */
const DOT = [[1, 8], [2, 16], [4, 32], [64, 128]];
class Canvas {
  constructor(cols, rows) {
    this.cols = cols; this.rows = rows; this.w = cols * 2; this.h = rows * 4;
    this.bits = new Uint8Array(cols * rows); this.color = new Array(cols * rows).fill("");
  }
  dot(x, y, color) {
    x = Math.floor(x); y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y >> 2) * this.cols + (x >> 1);
    this.bits[i] |= DOT[y & 3][x & 1]; this.color[i] = color;
  }
  line(x0, y0, x1, y1, color, dash = 0) {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    for (let i = 0; i <= n; i++) if (!dash || i % (2 * dash) < dash) this.dot(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, color);
  }
  path(pts, color) { for (let i = 1; i < pts.length; i++) this.line(...pts[i - 1], ...pts[i], color); }
  draw(frame, x, y, ascii) {
    for (let i = 0; i < this.bits.length; i++) {
      const b = this.bits[i];
      if (!b) continue;
      let c = String.fromCharCode(0x2800 + b);
      if (ascii) { const top = b & 27, low = b & 228; c = b === 255 ? "#" : top && low ? "*" : top ? "'" : "."; }
      frame.put(x + i % this.cols, y + Math.floor(i / this.cols), c, this.color[i]);
    }
  }
}

/* Figures three rows high for the one number that matters. */
const GLYPHS = {
  0: "█▀█ █ █ ▀▀▀", 1: "▀█   █  ▀▀▀", 2: "▀▀█ █▀▀ ▀▀▀", 3: "▀▀█ ▀▀█ ▀▀▀", 4: "█ █ ▀▀█   ▀", 5: "█▀▀ ▀▀█ ▀▀▀",
  6: "█▀▀ █▀█ ▀▀▀", 7: "▀▀█   █   ▀", 8: "█▀█ █▀█ ▀▀▀", 9: "█▀█ ▀▀█ ▀▀▀", ".": "    ▀", "%": "▀ █ ▄▀  ▀ ▀",
};
function bigText(frame, x, y, text, style) {
  for (const c of text) {
    if (c === ".") { frame.put(x, y + 2, "▀", style); x += 2; continue; }
    const g = GLYPHS[c];
    for (let r = 0; r < 3; r++) frame.put(x, y + r, g.slice(r * 4, r * 4 + 3).padEnd(3), style);
    x += 4;
  }
  return x;
}
const bigWidth = text => [...text].reduce((n, c) => n + (c === "." ? 2 : 4), 0);
