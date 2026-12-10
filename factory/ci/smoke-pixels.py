#!/usr/bin/env python3
"""Check the original mode-3 demo through an Android screencap (no Pillow)."""
import math
from pathlib import Path
import struct
import sys

def geometry(w, h):
    s = min(w * .54 / 240, h * .80 / 160)
    return s, (w - s * 240) / 2, h * .43 - s * 80

def observe(raw):
    if len(raw) < 16:
        raise ValueError("screencap header missing")
    w, h, fmt = struct.unpack_from("<III", raw)
    if not (640 <= w <= 3840 and 320 <= h <= 2160 and w > h and fmt in (1, 2)):
        raise ValueError(f"expected landscape RGBA/RGBX, got {w}x{h} format {fmt}")
    if len(raw) != 16 + w * h * 4:
        raise ValueError("unexpected screencap length")
    s, x0, y0 = geometry(w, h)

    def rgb(x, y):
        i = 16 + 4 * (y * w + x)
        return raw[i], raw[i + 1], raw[i + 2]

    for row, channel in ((24, 0), (60, 1), (137, 2)):
        for col in (32, 80, 160, 208):
            c = rgb(int(x0 + col*s), int(y0 + row*s))
            if c[channel] < 200 or any(v > 40 for i, v in enumerate(c) if i != channel):
                raise ValueError(f"guest band {channel}, {col},{row}: RGB {c}")
    xs = [
        x for x in range(math.ceil(x0), math.floor(x0+240*s))
        if all(min(rgb(x, int(y0+row*s))) >= 212 for row in (82, 85))
    ]
    if not xs or xs[-1] - xs[0] + 1 != len(xs) or not 5*s <= len(xs) <= 11*s:
        raise ValueError("missing/malformed white guest marker")
    return w, h, round(((sum(xs)/len(xs) + .5) - x0)/s)

def check(raw, phase, base=None):
    w, h, center = observe(raw)
    if phase == "start" and abs(center-124) > 2:
        raise ValueError(f"guest marker did not return to center: x={center}")
    if phase == "right" and not base + 4 <= center <= 237:
        raise ValueError(f"guest marker did not move right: x={base} -> {center}")
    if phase not in ("start", "right"):
        raise ValueError(f"unknown phase {phase}")
    return w, h, center

def mock(marker=None, bands=True):
    w, h = 800, 450
    s, x0, y0 = geometry(w, h)
    black, red, green, blue, white = (bytes(row) for row in (
        (20,27,38,255), (255,0,0,255), (0,255,0,255), (0,0,255,255), (255,255,255,255)))
    raster = bytearray(black*(w*h))
    start, end = math.ceil(x0), math.floor(x0+240*s)
    if bands:
        for y in range(math.ceil(y0), math.floor(y0+160*s)):
            row = (y-y0)/s
            color = red if row < 48 else green if row < 112 else blue
            raster[4*(y*w+start):4*(y*w+end)] = color*(end-start)
        if marker is not None:
            a, b = math.ceil(x0+marker*s), math.floor(x0+(marker+8)*s)
            for y in range(math.ceil(y0+80*s), math.floor(y0+88*s)):
                raster[4*(y*w+a):4*(y*w+b)] = white*(b-a)
    return struct.pack("<IIII", w, h, 1, 0) + raster

def self_test():
    assert abs(check(mock(120), "start")[2]-124) <= 1
    assert abs(check(mock(180), "right", 124)[2]-184) <= 1
    for raw, phase, base in (
        (mock(bands=False), "start", None), (mock(), "start", None),
        (mock(120), "right", 124), (mock(180), "start", None),
        (mock(120)[:-4], "start", None),
    ):
        try:
            check(raw, phase, base)
        except ValueError:
            continue
        raise AssertionError(f"negative {phase} accepted")
    print("PASS screenshot checker: 2 controls, 5 intentional failures")

if __name__ == "__main__":
    try:
        if sys.argv[1:] == ["--self-test"]:
            self_test()
        else:
            capture, phase, *remaining = sys.argv[1:]
            args = [int(x) for x in remaining]
            if len(args) != (1 if phase == "right" else 0):
                raise ValueError("usage: smoke-pixels.py screencap.raw start|right [baseline-x]")
            print(*check(Path(capture).read_bytes(), phase, *args))
    except (OSError, ValueError) as e:
        sys.exit(str(e))
