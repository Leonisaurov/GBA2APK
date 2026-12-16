#!/usr/bin/env python3
"""Keep the known Stats failure separate from other playable Apotris paths."""
import json
import sys
from pathlib import Path

root = Path(sys.argv[1])
header = b"P6\n240 160\n255\n"


def require(value, reason):
    if not value:
        raise ValueError(reason)


def title_ink(frame):
    raw = (root / "ref" / f"frame-{frame:04}.ppm").read_bytes()
    require(raw.startswith(header) and len(raw) == len(header) + 240 * 160 * 3,
            f"invalid stock frame {frame}")
    data = raw[len(header):]
    return {(x, y) for y in range(2, 15) for x in range(48)
            if min(data[(y*240+x)*3:(y*240+x)*3+3]) >= 70}


stop = json.loads((root / "frontier.json").read_text())
require(stop["detachedReady"] and stop["mode"] == "Thumb"
        and stop["classification"] == "cart-data-untranslated"
        and stop["pc"] == "0x0804b6e0" and stop["address"] == "0x080855c4",
        "the bounded renderer frontier changed; investigate without weakening the exact check")
log = (root / "java.log").read_text().splitlines()
frames = [int(line.split()[1]) for line in log if line.startswith("FRAME ")]
require(frames and frames[-1] == 265, "the previous safe frame boundary changed")
require(not title_ink(246) and not title_ink(276) and len(title_ink(326)) == 70
        and title_ink(346) == title_ink(326), "stock did not enter and remain in Stats")
print("PASS Apotris Stats frontier: stock displays Stats; detached Java enters the replacement method and stops at the later builder read")
