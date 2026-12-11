"""Verify exactly 48 stock observations, including edge offsets of this fixture."""
import sys

rows = {}
for line in sys.stdin:
    thumb, iwram, refill, cfg, ticks = (int(field, 0) for field in line.strip().split(","))
    key = (thumb, iwram, refill, cfg)
    if key in rows:
        raise ValueError(f"duplicate observation: {key}")
    rows[key] = ticks

settings = (0, 4, 0x10, 0x14, 0x4000, 0x4014)
stock = {
    (0, 0): (1543, 1542, 1030, 1029, 1540, 1026),
    (0, 1): (5127, 4870, 3846, 3589, 5124, 3586),
    (1, 0): (772, 771, 516, 515, 769, 512),
    (1, 1): (2820, 2563, 2308, 2051, 2817, 2048),
}
expected = {
    (thumb, iwram, refill, cfg): (768 if refill else 256) if iwram else ticks
    for (thumb, refill), fetches in stock.items()
    for cfg, ticks in zip(settings, fetches)
    for iwram in (0, 1)
}
if rows != expected:
    absent = expected.keys() - rows.keys()
    extra = rows.keys() - expected.keys()
    wrong = [(key, expected[key], rows[key]) for key in expected.keys() & rows.keys()
             if expected[key] != rows[key]]
    raise SystemExit(f"stock fetch oracle mismatch: absent={absent} extra={extra} wrong={wrong}")
print("PASS 48 stock fetch-only observations", file=sys.stderr)
