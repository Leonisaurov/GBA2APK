"""Check both guest prefix lengths against one local bus model (no fitted per-lane load costs)."""
import sys

rows = {}
for line in sys.stdin:
    *lane, ticks = (int(field, 0) for field in line.strip().split(","))
    key = tuple(lane)
    if key in rows:
        raise SystemExit(f"duplicate measurement {key}")
    rows[key] = ticks

expected = {}
for ops in (48, 96):
    for thumb in (0, 1):
        for iwram in (0, 1):
            for cfg in (0, 4, 16, 20):
                n = 4 if cfg & 4 else 5
                s = 2 if cfg & 16 else 3
                if iwram:
                    baseline = ops
                else:
                    units = 1 if thumb else 2
                    # Layout-specific start/read intercept from 96-op capture.
                    boundary = n - 1 if thumb else n + s - 1
                    baseline = ops * units * s + boundary
                for target, width in ((0, 2), (1, 2), (1, 4), (2, 2), (2, 4), (3, 2), (3, 4)):
                    if not target:
                        extra = 0
                    else:
                        # Nonseq data beat(s), one internal cycle, then
                        # nonseq rather than seq fetch if the PC is in WS0.
                        data = {
                            1: 1,
                            2: 3 if width == 2 else 6,
                            3: n if width == 2 else n + s,
                        }[target]
                        extra = 1 + data + (0 if iwram else n - s)
                    expected[ops, thumb, iwram, cfg, target, width] = baseline + ops * extra

if rows != expected:
    absent, extra = expected.keys() - rows.keys(), rows.keys() - expected.keys()
    wrong = [(key, expected[key], rows[key]) for key in expected.keys() & rows.keys()
             if rows[key] != expected[key]]
    raise SystemExit(f"load-prefix mismatch: absent={absent}, extra={extra}, wrong={wrong}")
print(f"PASS {len(expected)} exact stock prefix observations (48 and 96 ops)")
