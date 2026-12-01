#!/usr/bin/env python3
"""Compare a captured frame with the authored sprite-hmosaic test reference."""
import argparse
import hashlib
from pathlib import Path

from PIL import Image

EXPECTED_BLOB = "f4c30a1be538feab3bbc3e399566b3c467b335f0"
TEST_REVISION = "407514de4f11364ddde42ed6b7eb07e7e04e435d"


def read_reference(path):
    blob = path.read_bytes()
    if hashlib.sha1(f"blob {len(blob)}\0".encode() + blob).hexdigest() != EXPECTED_BLOB:
        raise SystemExit(f"Wrong expected.png revision; use {TEST_REVISION}")
    with Image.open(path) as source:
        ref = source.convert("RGB")
    if ref.size != (2056, 1480):
        raise SystemExit("Unexpected reference dimensions")
    # The author screenshot includes window chrome. Sample the center of
    # each 8x8 block of its 240x160 viewport and remove screenshot color bias.
    return [
        tuple(255 if value >= 128 else 0 for value in ref.getpixel((72 + 8*x, 120 + 8*y)))
        for y in range(160)
        for x in range(240)
    ]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("frame", type=Path, help="240x160 PPM from the detached run")
    parser.add_argument("reference", type=Path, help="author expected.png")
    args = parser.parse_args()
    expected = read_reference(args.reference)
    with Image.open(args.frame) as source:
        if source.format != "PPM" or source.size != (240, 160):
            parser.error("expected a 240x160 PPM")
        frame = source.convert("RGB")
    mismatch = sum(frame.getpixel((i % 240, i // 240)) != p for i, p in enumerate(expected))
    print(f"sprite-hmosaic: {mismatch} mismatches out of {len(expected)} pixels (normalized author reference)")
    return int(mismatch != 0)


if __name__ == "__main__":
    raise SystemExit(main())
