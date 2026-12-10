#!/usr/bin/env python3
"""Regression cases for the libretro frontend, without a core or copyrighted inputs."""
import contextlib
import ctypes
import io
from pathlib import Path
import runpy
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch


class Core:
    def __init__(self, scenario):
        self.frame = 0
        self.scenario = scenario
        self.retro_set_video_refresh = lambda cb: setattr(self, "video", cb)
        self.retro_set_environment = lambda cb: setattr(self, "env", cb)
        self.retro_load_game = lambda _: True

    def __getattr__(self, name):
        if name.startswith("retro_set_") or name in ("retro_unload_game", "retro_deinit"):
            return lambda *args: None
        raise AttributeError(name)

    def retro_init(self):
        valid, unknown = ctypes.c_int(2), ctypes.c_int(99)
        assert self.env(10, ctypes.byref(valid))
        assert not self.env(10, ctypes.byref(unknown))

    def retro_run(self):
        self.frame += 1
        if self.scenario == "missing" and self.frame == 2:
            return
        if self.scenario == "null" and self.frame == 2:
            self.video(None, 240, 160, 480)
            return
        width, height = (0, 0) if self.scenario == "empty" else (240, 160)
        pitch = {"bad-pitch": 2, "padded": 482}.get(self.scenario, 480)
        # RGB565 red distinguishes retained valid format from accidental fallback.
        pixels = (0xf800).to_bytes(2, sys.byteorder) * 240
        data = ctypes.create_string_buffer((pixels + bytes([self.frame])*(max(480, pitch)-480))*160)
        self.video(data, width, height, pitch)


script = Path(__file__).with_name("compare_mgba.py")
with TemporaryDirectory() as directory:
    folder = Path(directory)
    rom, ppm = folder/"mock.gba", folder/"output.ppm"
    rom.write_bytes(b"mock")
    ppm.write_bytes(b"P6\n240 160\n255\n" + bytes((255, 0, 0))*38400)
    for scenario, bad_frame in (
        ("valid", 0), ("padded", 0), ("empty", 1), ("bad-pitch", 1), ("null", 2), ("missing", 2)
    ):
        stdout = io.StringIO()
        with patch.object(ctypes, "CDLL", return_value=Core(scenario)), patch.object(
            sys, "argv", [str(script), "unused", str(rom), str(ppm), "--frames", "3", "--stable", "3"]
        ), contextlib.redirect_stdout(stdout):
            try:
                runpy.run_path(str(script), run_name="__main__")
            except SystemExit as error:
                assert bad_frame and f"cuadro {bad_frame}:" in str(error), (scenario, error)
            else:
                assert not bad_frame and "38400 píxeles idénticos" in stdout.getvalue(), scenario
print("PASS mGBA video contract: two valid strides; empty, truncated, NULL and missing frames fail")
