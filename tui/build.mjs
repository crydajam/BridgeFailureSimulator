/* Builds the two launchers, bridge.sh and bridge.ps1. Usage: node tui/build.mjs [output folder] */
import { readFileSync, writeFileSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const read = name => readFileSync(new URL(name, import.meta.url), "utf8");

/* The borrowed runtime. To update it, change VERSION and every checksum together. */
const VERSION = "v0.15.0";
const BASE = `https://github.com/quickjs-ng/quickjs/releases/download/${VERSION}`;
const UNIX = [
  ["Linux-x86_64 | Linux-amd64", "qjs-linux-x86_64", "6f87100b30b2212d529b2024213d27c3ea8082d8b4ec5aec0f01e8a0824c4e1d"],
  ["Linux-aarch64 | Linux-arm64", "qjs-linux-aarch64", "72782b85afb49d4c1228495138fd38771fff949a6ecee3d8151077cd127d7072"],
  ["Linux-armv7* | Linux-armv8l", "qjs-linux-armv7", "cc08614209b746f5a18eee0b17b297b20a76199b6e1ac16c1cedbfbd750cc69b"],
  ["Linux-i?86", "qjs-linux-x86", "51986e51d053dd919efc05a7d1f4f2a2723f431accd0ea58059eabebe18c46a4"],
  ["Linux-riscv64", "qjs-linux-riscv64", "2cac83e0047be32dadbab7add881411a660f8bbbb44bb9af0d51f0fe0c292834"],
  ["Darwin-*", "qjs-darwin", "b17a9e1c23636a831cd94b97ffd79ec78b73941a51e40a8f2c2a0a5d896fa3e4"],
];
const X64 = ["qjs-windows-x86_64.exe", "f157d58a9e14e958991e4b0f01b3a6d1d7dc25f3ae78f85c6c8da01c19bf77bf"];
const X86 = ["qjs-windows-x86.exe", "46c234ce9fd2f13578d0967afac52a44fa3c44c17354a30c9236dc5c42d01f01"];

const app = ["../simulator/engine.js", "host.js", "screen.js", "bridge.js", "app.js"].map(read).join("\n").trimEnd()
  // Plain ASCII survives every shell, code page and copy and paste.
  .replace(/[^\x00-\x7f]/g, c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
if (/^(BRIDGE_APP|'@)/m.test(app)) throw new Error("A line of the app would end the launcher's text block early");

const parts = {
  APP: app, BASE,
  SH_RUNTIMES: UNIX.map(([match, file, sha]) => `      ${match}) file=${file} sha=${sha} ;;`).join("\n"),
  PS_X64: `$file = '${X64[0]}'; $sha = '${X64[1]}'`, PS_X86: `$file = '${X86[0]}'; $sha = '${X86[1]}'`,
};
const out = process.argv[2] || fileURLToPath(new URL("..", import.meta.url));
for (const kind of ["sh", "ps1"]) {
  const text = read(`launch.${kind}`).replace(/%([A-Z_0-9]+)%/g, (_, name) => {
    if (parts[name] === undefined) throw new Error(`launch.${kind} asks for unknown part ${name}`);
    return parts[name];
  });
  if (/[^\x00-\x7f]/.test(text)) throw new Error(`launch.${kind} must be plain ASCII`);
  const file = join(out, `bridge.${kind}`);
  writeFileSync(file, text);
  if (kind === "sh") chmodSync(file, 0o755);
  console.log(`Wrote bridge.${kind}, ${(text.length / 1024).toFixed(0)} KB`);
}
