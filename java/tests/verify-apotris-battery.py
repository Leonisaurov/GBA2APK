#!/usr/bin/env python3
"""Validate cold Java save persistence and independent mGBA startup."""
from pathlib import Path
import sys

root = Path(sys.argv[1])
header = b"P6\n240 160\n255\n"


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def menu_ink(name):
    raw = (root / name).read_bytes()
    require(raw.startswith(header) and len(raw) == len(header) + 240 * 160 * 3,
            f"invalid frame: {name}")
    colors = raw[len(header):]
    # Bright menu glyphs, ignoring the moving dark pieces in the backdrop.
    return {(x, y) for y in range(2, 14) for x in range(120)
            if min(colors[(240*y+x)*3:(240*y+x)*3+3]) >= 70}


def completed(name, frames):
    log = (root / f"{name}.log").read_text().splitlines()
    require("GBA2APK_DETACHED_READY" in log
            and f"GBA2APK_DETACHED_COMPLETE frames={frames}" in log,
            f"not a completed detached JVM: {name}")


expected = None
saves = []
for branch in ("record", "unconfirmed"):
    completed(branch, 1150)
    completed(f"cold-{branch}", 320)
    original = (root / f"{branch}.sav").read_bytes()
    reexport = (root / f"cold-{branch}.sav").read_bytes()
    require(len(original) == 65536 and original == reexport,
            f"cold JVM changed or lost the battery save: {branch}")
    saves.append(original)
    for name in (f"java-cold-{branch}/frame-0320.ppm", f"ref-{branch}/frame-0326.ppm"):
        ink = menu_ink(name)
        if expected is None:
            expected = ink
        require(len(ink) == 167 and ink == expected, f"Play > Marathon heading differs: {name}")

require(saves[0] != saves[1], "confirmation and no-confirmation saves must differ")
print("PASS Apotris battery: confirmation changes SRAM, two fresh detached JVMs re-export it unchanged")
print("PASS mGBA accepts both Java saves and reaches the same Play > Marathon heading")
