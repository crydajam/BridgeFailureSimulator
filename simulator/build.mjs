/* Builds docs/index.html, the single-file simulator. Usage: node simulator/build.mjs [output] */
import { readFileSync, writeFileSync } from "node:fs";
import { ISO_CSS } from "./kit/iso-kit.mjs";
import * as scene from "./scene.mjs";

const read = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
const parts = {
  ...scene, ISO_CSS,
  STYLE: read("style.css"), ENGINE: read("engine.js"), APP: read("app.js"),
  DATA: JSON.stringify(scene.DATA, (_, v) => (typeof v === "number" ? Number(v.toFixed(6)) : v)),
  KIT_LICENSE: read("kit/LICENSE"),
  LIVE: read("live.mjs").replace(/^export /gm, ""),
};
const page = read("page.html").replace(/%([A-Z_]+)%/g, (_, name) => {
  if (parts[name] === undefined) throw new Error(`page.html asks for unknown part ${name}`);
  return parts[name];
});
const out = process.argv[2] || new URL("../docs/index.html", import.meta.url);
writeFileSync(out, page);
console.log(`Wrote ${(page.length / 1024).toFixed(0)} KB`);
