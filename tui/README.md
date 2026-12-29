# Terminal version

These files build two launchers, `bridge.sh` and `bridge.ps1`, in the project's top folder. Each is
the whole app in one readable file. You need Node.js to build them, but there are no packages to
install.

```bash
node tui/build.mjs                  # writes bridge.sh and bridge.ps1
python -m pytest tests/test_tui.py  # runs real sessions and checks nothing is left behind
```

Edit the files here, never the launchers. Commit the rebuilt launchers with your change, or the test
that compares them will fail.

| File | Contents |
|---|---|
| `launch.sh`, `launch.ps1` | Find or borrow a runtime, start the app, clean up |
| `app.js` | Settings, tests, the five screens and the keys |
| `bridge.js` | The bridge, drawn in dots |
| `screen.js` | Colours, the character grid and the dot canvas |
| `host.js` | The terminal, timers and file access of each runtime |
| `build.mjs` | Puts everything together, and pins the borrowed runtime |

The maths is `simulator/engine.js`, the same file the browser version uses.

## How it picks a runtime

1. Node, Bun, then Deno, if installed. Each must first get three known answers right, which skips
   broken or outdated copies.
2. Otherwise [QuickJS](https://github.com/quickjs-ng/quickjs), a single file of about 2 MB. The
   launcher checks it against a SHA-256 written in `build.mjs` before running it.

Set `BRIDGE_RUNTIME` to `node`, `bun`, `deno` or `quickjs` to choose one yourself.

To update QuickJS, change `VERSION` and every checksum in `build.mjs` together, then rebuild. Run the
tests with `BRIDGE_TEST_DOWNLOAD=1` to include it.

## How it cleans up

Everything goes in one private folder: in `/dev/shm`, which is memory, on most Linux systems, and in
the temporary folder elsewhere. The launcher deletes it on exit, including after Ctrl+C, a closed
window or a crash. If the launcher itself is killed outright, or a Windows window is closed, the next
run deletes what was left. Runtime caches that would go in your home folder are turned off.
