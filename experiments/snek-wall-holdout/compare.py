"""Validate directional movement, wall loss and restart in independent cold processes."""
import re
import sys
from pathlib import Path

root = Path(sys.argv[1])
pattern = re.compile(r"(No restart|Start after wall) start=(\d+) up=(\d+) wall=(\d+) reset=(\d+) restart=(\d+) move=(\d+) F560.len=(\d+)")
jvm = [pattern.fullmatch(line) for line in (root / "java-wall").read_text().splitlines()]
if len(jvm) != 2 or not all(jvm) or [m[1] for m in jvm] != ["No restart", "Start after wall"]:
    raise SystemExit("Unexpected detached Java witness")
a, b = (tuple(map(int, m.groups()[1:])) for m in jvm)
if not (a[:4] == b[:4] and 120 < a[0] < a[1] < a[2] < a[3] < 400
        and a[4:] == (0, 0, 0) and 400 < b[4] < b[5] <= 560 and b[6] == 4):
    raise SystemExit(f"Detached Java failed wall/restart contrast: {a}, {b}")


def stock(name):
    rows = [tuple(map(int, line.split())) for line in (root / name).read_text().splitlines()]
    if not rows or any(len(row) != 4 or not 1 <= row[0] <= 560 for row in rows):
        raise SystemExit(f"Invalid mGBA state rows: {name}")
    if any(left[0] >= right[0] for left, right in zip(rows, rows[1:])):
        raise SystemExit(f"Non-monotonic mGBA state rows: {name}")
    return rows


lose, restart = stock("stock-wall"), stock("stock-restart")
expected_loss = [(0, 0, 0)] + [(4, 22, y) for y in range(11, 1, -1)] + [(0, 0, 0)]
if ([row[1:] for row in lose] != expected_loss or lose != restart[:len(lose)]
        or not 120 < lose[1][0] < lose[-1][0] < 400
        or [row[1:] for row in restart[len(lose):]] != [(4, 22, 11), (4, 21, 11)]
        or not 400 < restart[-2][0] < restart[-1][0] <= 560):
    raise SystemExit(f"mGBA failed wall/restart contrast: {lose}, {restart}")
print("PASS Snek wall loss and restart: detached Java and mGBA lose at the wall and only resume with Start")
