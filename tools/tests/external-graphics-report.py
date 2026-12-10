#!/usr/bin/env python3
"""Exercise report control flow using synthetic PPMs, without playing any ROM."""
import contextlib
import hashlib
import io
import json
from pathlib import Path
import runpy
import signal
import subprocess
import sys
import tempfile
from unittest.mock import patch

target = Path(__file__).resolve().parents[1] / "check-external-graphics.py"
main = runpy.run_path(str(target))["main"]
g = main.__globals__
w, h, frames = g["W"], g["H"], g["FRAMES"]
names = ["bgx", "sprite-hmosaic"]
pixels = [(0, 0, 0)] * (w*h)
expected = {name: pixels for name in names}
ppm = f"P6\n{w} {h}\n255\n".encode() + bytes(3*w*h)


def trial(kind):
    ran = []

    def run(cmd, env, limit):
        out = Path(cmd[3])
        ran.append(out.name)
        out.mkdir()
        count = 3 if kind == "timeout" and out.name == names[0] else frames
        (out / "run.log").write_text("".join(f"FRAME {i}\n" for i in range(1, count+1)))
        (out / "runtime-empty").touch()
        if count == 3:
            return -signal.SIGKILL, True
        if kind == "malformed" and out.name == names[0]:
            (out / "last.ppm").write_bytes(b"incomplete")
        elif not (kind == "missing" and out.name == names[0]):
            (out / "last.ppm").write_bytes(ppm)
        return 0, False

    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        rom_hashes = {}
        for name in names:
            (root / (name + ".gba")).write_bytes(name.encode())
            rom_hashes[name] = hashlib.sha256(name.encode()).hexdigest()
        dest = io.StringIO()
        argv = [str(target), folder, "--bgx-reference", "ignored.png"]
        with patch.dict(g, {"ROM_HASHES": rom_hashes, "snapshot_cases": lambda *_: expected, "run_probe": run}), \
             patch.object(sys, "argv", argv), contextlib.redirect_stdout(dest):
            rc = main()
    assert ran == names, ran
    report = json.loads(dest.getvalue())["results"]
    assert report[names[1]] == dict(verdict="verified", pixels=w*h, mismatches=0, completeFrames=frames)
    if kind == "all":
        assert (rc, report[names[0]]) == (0, report[names[1]])
    else:
        assert rc == 1
        assert report[names[0]] == dict(verdict="blocked", stage="timeout" if kind == "timeout" else "artifact",
                                        completeFrames=3 if kind == "timeout" else frames)


for case in ["all", "timeout", "missing", "malformed"]:
    trial(case)
print("PASS isolated graphics reports retain later cases after timeout, missing capture or malformed capture")

from unittest.mock import MagicMock
import os

for timed_out in (False, True):
    proc = MagicMock(pid=7123)
    proc.__enter__.return_value = proc
    proc.wait.side_effect = [subprocess.TimeoutExpired(["bash"], 120), -9] if timed_out else [0]
    with patch.object(subprocess, "Popen", return_value=proc) as popen, patch.object(os, "killpg") as kill:
        assert g["run_probe"](["bash"], {}, 120) == ((-9, True) if timed_out else (0, False))
        popen.assert_called_once_with(["bash"], env={}, start_new_session=True)
        if timed_out:
            kill.assert_called_once_with(7123, signal.SIGKILL)
            assert proc.wait.call_count == 2
        else:
            kill.assert_not_called()
print("PASS timeout terminates and reaps the probe process group before continuing")
