/* The few things the app needs from its runtime: a terminal, timers and one optional file.
   Node, Bun and Deno share the first branch. QuickJS, the 2 MB fallback, has the second. */
const host = await (async () => {
  if (typeof process !== "undefined" && process.versions) {
    const fs = await import("node:fs");
    const { stdin, stdout, env } = process;
    const name = globalThis.Deno ? "Deno " + Deno.version.deno : globalThis.Bun ? "Bun " + Bun.version : "Node " + process.versions.node;
    return {
      name, args: process.argv.slice(2), env: k => env[k] || "",
      tty: !!(stdin.isTTY && stdout.isTTY),
      size: () => [stdout.columns || 0, stdout.rows || 0],
      write: s => { stdout.write(s); },
      open(onInput, onResize, onEnd) {
        stdin.setRawMode(true);
        stdin.setEncoding("latin1");
        stdin.on("data", onInput);
        stdin.on("end", onEnd);
        stdin.resume();
        stdout.on("resize", onResize);
        stdout.on("error", onEnd);
        for (const s of ["SIGTERM", "SIGHUP", "SIGINT"]) process.on(s, onEnd);
      },
      close() { try { stdin.setRawMode(false); } catch { /* the terminal is already gone */ } },
      later: (ms, f) => { setTimeout(f, ms); },
      save(path, text) { try { fs.writeFileSync(path, text, { flag: "wx" }); return ""; } catch (e) { return e.code || String(e); } },
      exit: code => process.exit(code),
    };
  }
  const std = await import("qjs:std"), os = await import("qjs:os");
  /* Keys are read on a second thread, which loads this same file and stops here. On Windows a read
     waits for the next typed character, and on the main thread that would freeze the app. */
  const main = os.Worker.parent;
  if (main) {
    const bytes = new Uint8Array(4096);
    for (let n; (n = os.read(0, bytes.buffer, 0, bytes.length)) > 0;) main.postMessage(String.fromCharCode(...bytes.subarray(0, n)));
    main.postMessage(null);
    await new Promise(() => {});
  }
  let keys;
  return {
    name: "QuickJS " + navigator.userAgent.split("/")[1], args: scriptArgs.slice(1), env: k => std.getenv(k) || "",
    tty: os.isatty(0) && os.isatty(1),
    size: () => os.ttyGetWinSize(1) || [0, 0],
    write: s => { std.out.puts(s); std.out.flush(); },
    open(onInput, onResize, onEnd) {
      os.ttySetRaw(0);
      keys = new os.Worker(scriptArgs[0]);
      keys.onmessage = e => { if (e.data === null) onEnd(); else onInput(e.data); };
      for (const s of [os.SIGTERM, os.SIGINT, os.SIGHUP]) if (s) os.signal(s, onEnd);
      // It has no resize event, so look four times a second.
      let last = String(this.size());
      const look = () => { const now = String(this.size()); if (now !== last) { last = now; onResize(); } os.setTimeout(look, 250); };
      look();
    },
    close() { keys.onmessage = null; },            // it restores the terminal mode itself on exit
    later: (ms, f) => { os.setTimeout(f, ms); },
    save(path, text) {
      const fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o644);
      if (fd < 0) return fd === -17 ? "EEXIST" : std.strerror(-fd);
      os.close(fd);
      const f = std.open(path, "w");
      if (!f) return "cannot write";
      f.puts(text); f.close();
      return "";
    },
    exit: code => std.exit(code),
  };
})();
