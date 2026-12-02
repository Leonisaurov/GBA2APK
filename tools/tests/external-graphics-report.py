#!/usr/bin/env python3
"""Exercise report control flow using synthetic PPMs, without playing any ROM."""
import contextlib
import hashlib
import io
import json
from pathlib import Path
import runpy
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

    def run(cmd, **kw):
        out = Path(cmd[3])
        ran.append(out.name)
        out.mkdir()
        count = 3 if kind == "timeout" and out.name == names[0] else frames
        (out / "run.log").write_text("".join(f"FRAME {i}\n" for i in range(1, count+1)))
        (out / "runtime-empty").touch()
        if count == 3:
            raise subprocess.TimeoutExpired(cmd, kw["timeout"])
        if kind == "malformed" and out.name == names[0]:
            (out / "last.ppm").write_bytes(b"incomplete")
        elif not (kind == "missing" and out.name == names[0]):
            (out / "last.ppm").write_bytes(ppm)
        return subprocess.CompletedProcess(cmd, 0)

    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        rom_hashes = {}
        for name in names:
            (root / (name + ".gba")).write_bytes(name.encode())
            rom_hashes[name] = hashlib.sha256(name.encode()).hexdigest()
        dest = io.StringIO()
        argv = [str(target), folder, "--bgx-reference", "ignored.png"]
        with patch.dict(g, {"ROM_HASHES": rom_hashes, "snapshot_cases": lambda *_: expected}), \
             patch.object(subprocess, "run", run), patch.object(sys, "argv", argv), contextlib.redirect_stdout(dest):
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
