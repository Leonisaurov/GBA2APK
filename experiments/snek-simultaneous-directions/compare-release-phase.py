"""Compare both diagonal release windows without claiming whole-frame parity."""
from pathlib import Path
import sys

root = Path(sys.argv[1])
for mask, x2, x4 in (("60", 21, 20), ("50", 23, 24)):
    poses = [(22, 10), (x2, 10), (x2, 9), (x4, 9)]
    for engine, entry, shift in (("j", 198, 0), ("m", 199, 8)):
        expected = [(entry, 22, 11)] + [(231 + shift + 8*i, *p) for i, p in enumerate(poses)]
        for release in range(247 + shift, 253 + shift):
            witness = root / f"phase-{engine}-{mask}-{release}"
            observed = [tuple(map(int, line.split())) for line in witness.read_text().splitlines()]
            if observed != expected:
                raise AssertionError((engine, mask, release, observed, expected))
print("SNEK_DIAGONAL_RELEASE_WINDOW_OK: both directions, six release indices per runtime, four exact moves per route")
