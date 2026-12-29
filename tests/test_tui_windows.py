"""bridge.ps1 in a real Windows console. Needs Windows and pywinpty; CI runs it on every pull request."""
import os
import re
import sys
import tempfile
import threading
import time
from pathlib import Path

import pytest

if sys.platform != "win32":
    pytest.skip("Windows only", allow_module_level=True)
winpty = pytest.importorskip("winpty")

LAUNCHER = Path(__file__).resolve().parent.parent / "bridge.ps1"


def folders():
    return set(Path(tempfile.gettempdir()).glob("bridge-sim.*"))


class Session:
    def __init__(self, shell, runtime):
        env = {**os.environ, "BRIDGE_RUNTIME": runtime, "WT_SESSION": "test"}
        # The way people start it: the text of the file, run inside a session that lives on.
        command = f"Get-Content -Raw -LiteralPath '{LAUNCHER}' | Invoke-Expression; \"still here: [$env:BRIDGE_DIR]\""
        self.tty = winpty.PtyProcess.spawn([shell, "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", command], dimensions=(30, 100), env=env)
        self.out = ""
        threading.Thread(target=self.read, daemon=True).start()

    def read(self):
        while True:
            try:
                self.out += self.tty.read(65536)
            except (EOFError, OSError):
                return

    def wait_for(self, words, seconds=60):
        end = time.time() + seconds
        # The console may draw a gap by moving the cursor, so spaces don't count.
        while words.replace(" ", "") not in re.sub(r"\x1b\[[?<\d;]*[A-Za-z]|\s", "", self.out):
            assert time.time() < end, f"never saw {words!r} in:\n{self.out[-3000:]!r}"
            time.sleep(0.05)

    def press(self, keys, words):
        self.out = ""
        self.tty.write(keys)
        self.wait_for(words)


@pytest.mark.parametrize("shell", ["powershell.exe", "pwsh.exe"])
@pytest.mark.parametrize("runtime", ["node", "quickjs"])
def test_a_session_leaves_nothing_behind(shell, runtime):
    before = folders()
    s = Session(shell, runtime)
    try:
        s.wait_for("Will this bridge fail?")
        assert len(folders() - before) == 1
        s.press("f", "95% interval")
        s.press("\x1b[B\x1b[C", "8.5%")
        s.press("3", "How strong does this beam need to be?")
        s.press("\r", "This beam now has")              # Enter must act at once, not on the next key
        s.press("5", "What this app used on your computer")
        s.press("q", "still here: []")
        end = time.time() + 20                         # the shell ends by itself, with nothing stuck
        while s.tty.isalive():
            assert time.time() < end, "the session did not end"
            time.sleep(0.05)
    finally:
        if s.tty.isalive():
            s.tty.terminate(force=True)
    assert folders() == before
