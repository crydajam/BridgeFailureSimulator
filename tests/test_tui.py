"""The terminal version: right answers, a clean exit, and nothing left behind.

bridge.sh is generated. These tests run it the way a person would, in a pseudo-terminal, with a
private home and temporary folder that are inspected afterwards.
"""
import os
import re
import select
import shutil
import signal
import subprocess
import sys
import time
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
LAUNCHER = ROOT / "bridge.sh"

pytestmark = pytest.mark.skipif(sys.platform == "win32", reason="bridge.sh needs a Unix shell")
RUNTIMES = [r for r in ("node", "bun", "deno") if shutil.which(r)]
needs_node = pytest.mark.skipif(shutil.which("node") is None, reason="Node.js is not installed")
# Set by CI, and by anyone willing to download the 2 MB runtime while testing.
if os.environ.get("BRIDGE_TEST_DOWNLOAD"):
    RUNTIMES.append("quickjs")


class Box:
    """A private home, temporary folder and working folder for one run."""

    def __init__(self, path, runtime):
        self.home, self.temp, self.cwd = (path / d for d in ("home", "temp", "cwd"))
        for d in (self.home, self.temp, self.cwd):
            d.mkdir()
        self.env = {**os.environ, "HOME": str(self.home), "TMPDIR": str(self.temp), "XDG_RUNTIME_DIR": str(self.temp),
                    "XDG_CACHE_HOME": str(self.home / ".cache"), "BRIDGE_RUNTIME": runtime,
                    "TERM": "xterm-256color", "COLORTERM": "truecolor", "LC_ALL": "C.UTF-8"}

    def folders(self):
        """Working folders of this app, wherever they are."""
        return {d for base in (Path("/dev/shm"), self.temp, Path("/tmp")) if base.is_dir() for d in base.glob("bridge-sim.*")}

    def files(self):
        return [p for d in (self.home, self.temp, self.cwd) for p in d.rglob("*")]

    def run(self, *args, **kw):
        return subprocess.run(["sh", str(LAUNCHER), *args], env=self.env, cwd=self.cwd, capture_output=True,
                              text=True, encoding="utf-8", timeout=60, stdin=subprocess.DEVNULL, **kw)


@pytest.fixture
def box(tmp_path, request):
    return Box(tmp_path, getattr(request, "param", RUNTIMES[0] if RUNTIMES else "node"))


class Terminal:
    """bridge.sh in a pseudo-terminal. Leaving the block always ends it."""

    def __init__(self, box, *args, command=None, size=(100, 30)):
        import fcntl
        import pty
        import struct
        import termios
        self.box, self.out = box, b""
        ready, go = os.pipe()
        self.pid, self.fd = pty.fork()
        if self.pid == 0:
            os.read(ready, 1)
            os.chdir(box.cwd)
            argv = command or ["sh", str(LAUNCHER), *args]
            os.execvpe(argv[0], argv, box.env)
        fcntl.ioctl(self.fd, termios.TIOCSWINSZ, struct.pack("HHHH", size[1], size[0], 0, 0))
        os.write(go, b"x")

    def __enter__(self):
        return self

    def __exit__(self, *_):
        for s in (signal.SIGTERM, signal.SIGKILL):
            if self.ended(3 if s == signal.SIGTERM else 1, kill=s):
                break
        os.close(self.fd)

    def read(self, seconds):
        if select.select([self.fd], [], [], seconds)[0]:
            try:
                self.out += os.read(self.fd, 65536)
            except OSError:          # Linux reports the end of a terminal this way
                return False
        return True

    def text(self):
        return re.sub(r"\x1b\[[?<\d;]*[A-Za-z]", "", self.out.decode("utf-8", "replace"))

    def wait_for(self, words, seconds=30):
        end = time.time() + seconds
        while words not in self.text():
            assert time.time() < end, f"never saw {words!r} in:\n{self.text()[-3000:]}"
            self.read(0.1)

    def press(self, keys, words=None):
        self.out = b""
        os.write(self.fd, keys.encode())
        if words:
            self.wait_for(words)

    def folder(self):
        mine = [d for d in self.box.folders() if d.name.startswith(f"bridge-sim.{self.pid}.")]
        assert len(mine) == 1
        return mine[0]

    def ended(self, seconds=10, kill=None):
        """Exit status once the launcher ends, or None."""
        if getattr(self, "status", None) is not None:
            return True
        if kill:
            os.kill(self.pid, kill)
        end = time.time() + seconds
        while time.time() < end:
            self.read(0.02)
            pid, status = os.waitpid(self.pid, os.WNOHANG)
            if pid:
                self.status = os.waitstatus_to_exitcode(status)
                return True
        return False


@needs_node
def test_launchers_are_built_from_the_current_source(tmp_path):
    """bridge.sh and bridge.ps1 are generated. If this fails, run: node tui/build.mjs"""
    subprocess.run(["node", str(ROOT / "tui" / "build.mjs"), str(tmp_path)], check=True, timeout=60)
    for name in ("bridge.sh", "bridge.ps1"):
        assert (tmp_path / name).read_bytes() == (ROOT / name).read_bytes(), name


@pytest.mark.parametrize("box", RUNTIMES, indirect=True)
def test_answers_match_the_python_package(box):
    from bridge_risk import DESIGN_B, exact_normal
    from reference import integrated_pf
    assert box.run("--check").stdout.strip() == "ok"
    for dist, pf in (("normal", exact_normal(DESIGN_B)[1]), ("lognormal", integrated_pf(DESIGN_B.with_(dist="lognormal")))):
        out = box.run("--design", "B", "--dist", dist, "--snapshot", "1", "--ascii").stdout
        assert f"{float(f'{100 * pf:.2g}')}% fail" in out


@pytest.mark.parametrize("box", RUNTIMES, indirect=True)
def test_a_session_leaves_nothing_behind(box):
    with Terminal(box) as t:
        t.wait_for("Will this bridge fail?")
        folder = t.folder()
        assert folder.stat().st_mode & 0o077 == 0
        t.press("f", "95% interval")
        t.press("2", "Beams fail where the curves overlap")
        t.press("3", "How strong does this beam need to be?")
        t.press("\r", "This beam now has a safety factor of")
        t.press("4", "Which beam is safer?")
        t.press("5", "What this app used on your computer")
        t.press("q")
        assert t.ended() and t.status == 0
        assert t.out.rstrip().endswith(b"\x1b[?1049l\x1b[0m")      # the old screen is back
    assert not folder.exists()
    assert box.files() == []


@pytest.mark.parametrize("how", ["SIGTERM", "SIGHUP", "SIGINT"])
def test_signals_clean_up(box, how):
    with Terminal(box) as t:
        t.wait_for("Will this bridge fail?")
        folder = t.folder()
        assert t.ended(kill=getattr(signal, how))
    assert not folder.exists()
    assert box.files() == []


def test_closing_the_window_cleans_up(box):
    t = Terminal(box)
    t.wait_for("Will this bridge fail?")
    folder = t.folder()
    os.close(t.fd)
    for _ in range(100):
        if not folder.exists():
            break
        time.sleep(0.05)
    os.waitpid(t.pid, 0)
    assert not folder.exists()
    assert box.files() == []


def test_the_next_run_removes_what_a_killed_one_left(box):
    with Terminal(box) as t:
        t.wait_for("Will this bridge fail?")
        folder = t.folder()
        assert t.ended(kill=signal.SIGKILL)
    assert folder.exists()
    machine = (folder / "machine").read_text()
    (folder / "machine").write_text("a container\n")               # its process list is not ours
    assert box.run("--check").stdout.strip() == "ok"
    assert folder.exists()
    (folder / "machine").write_text(machine)
    with Terminal(box) as running:                                 # a live session is left alone
        running.wait_for("Will this bridge fail?")
        assert not folder.exists()
        mine = running.folder()
        assert box.run("--check").stdout.strip() == "ok"
        assert mine.exists()


def test_piped_into_a_shell(box):
    """curl ... | sh: the script is standard input, so keys must come from the terminal."""
    with Terminal(box, command=["sh", "-c", f'cat "{LAUNCHER}" | sh']) as t:
        t.wait_for("Will this bridge fail?")
        t.press("5", "What this app used on your computer")
        t.press("q")
        assert t.ended() and t.status == 0
    assert box.files() == []


def test_half_a_download_does_nothing(box):
    script = LAUNCHER.read_text()
    done = subprocess.run(["sh"], input=script[:len(script) // 2], env=box.env, cwd=box.cwd, text=True, capture_output=True, timeout=20)
    assert done.stdout == ""
    assert box.files() == []


def test_a_changed_runtime_is_refused(box, tmp_path):
    """A fake curl hands over the wrong file. It must never run."""
    tools, ran = tmp_path / "tools", tmp_path / "ran"
    tools.mkdir()
    (tools / "curl").write_text(f'#!/bin/sh\nwhile [ "$1" != -o ]; do shift; done\nprintf "#!/bin/sh\\ntouch {ran}\\n" >"$2"\n')
    (tools / "curl").chmod(0o755)
    box.env.update(PATH=f"{tools}:{box.env['PATH']}", BRIDGE_RUNTIME="quickjs")
    done = box.run("--check")
    assert done.returncode == 1 and "checksum" in done.stderr
    assert not ran.exists()
    assert box.files() == []


@pytest.mark.parametrize("box", RUNTIMES, indirect=True)
def test_save_is_the_only_file_kept(box):
    with Terminal(box, "--sf", "2") as t:
        t.wait_for("Will this bridge fail?")
        t.press("s", "Saved bridge-result.txt")
        t.press("s", "Saved bridge-result-2.txt")                  # never overwrites
        t.press("q")
        assert t.ended()
    assert sorted(p.name for p in box.files()) == ["bridge-result-2.txt", "bridge-result.txt"]
    text = (box.cwd / "bridge-result.txt").read_text(encoding="utf-8")
    assert "Safety factor: 2.00" in text and "--sf 2 --fy 8 --w 10 --p 25 --dist normal" in text


def test_mouse_resize_and_idle(box):
    import fcntl
    import struct
    import termios
    with Terminal(box) as t:
        t.wait_for("Will this bridge fail?")
        row = t.out.decode().split("\x1b[1;1H")[1].split("\x1b[2;1H")[0]
        at = re.sub(r"\x1b\[[\d;]*m", "", row).index("3 Factor") + 2
        t.press(f"\x1b[<0;{at};1M\x1b[<0;{at};1m", "How strong does this beam need to be?")
        fcntl.ioctl(t.fd, termios.TIOCSWINSZ, struct.pack("HHHH", 10, 40, 0, 0))
        t.out = b""
        t.wait_for("Make the")
        fcntl.ioctl(t.fd, termios.TIOCSWINSZ, struct.pack("HHHH", 40, 140, 0, 0))
        t.out = b""
        t.wait_for("How strong does this beam need to be?")
        while t.out:                                                # it settles, then draws nothing
            t.out = b""
            t.read(0.5)


@pytest.mark.parametrize("args, words", [
    (["--sf", "9"], "--sf must be between 1 and 4"), (["--design", "C"], "--design must be"),
    (["--dist", "flat"], "--dist must be"), (["--nope"], "Unknown option"), (["--p"], "Unknown option or missing value")])
def test_bad_options_are_explained(box, args, words):
    done = box.run(*args)
    assert done.returncode == 2 and words in done.stdout
    assert box.files() == []


@pytest.mark.parametrize("size", ["76x22", "80x24", "100x30", "200x60", "20x5"])
@pytest.mark.parametrize("extra", [[], ["--dist", "lognormal", "--sf", "4", "--fy", "2", "--p", "2"], ["--sf", "1", "--fy", "30", "--p", "50"]])
def test_every_screen_fits(box, size, extra):
    cols, rows = map(int, size.split("x"))
    for screen in "12345":
        done = box.run("--snapshot", screen, "--size", size, *extra)
        lines = done.stdout.rstrip("\n").split("\n")
        assert done.returncode == 0, done.stdout
        assert len(lines) <= rows and max(map(len, lines)) <= cols
        assert not re.search(r"NaN|undefined|Infinity|null", done.stdout)
