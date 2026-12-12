"""Check mixed load/store timing against one bounded nonprefetch bus rule."""
import itertools
import sys

rows = {}
for line in sys.stdin:
    *lane, ticks = (int(field, 0) for field in line.strip().split(","))
    key = tuple(lane)
    if key in rows:
        raise SystemExit(f"duplicate observation: {key}")
    rows[key] = ticks

expected = {}
for pairs, thumb, iwram, cfg in itertools.product((24, 48), (0, 1), (0, 1), (0, 4, 16, 20)):
    n, s = (4 if cfg & 4 else 5), (2 if cfg & 16 else 3)
    boundary = n - 1 if thumb else n + s - 1
    baseline = 2 * pairs if iwram else 2 * pairs * (1 if thumb else 2) * s + boundary
    fetch_penalty = 0 if iwram else n - s
    for store, load, width, mode, alias in itertools.product((0, 1), (0, 1), (2, 4), range(4), (0, 1)):
        if mode == 0 and (store, load, width) != (0, 0, 2):
            continue
        if (mode == 1 and load) or (mode == 2 and store):
            continue
        if alias and not (pairs == 48 and mode == 3 and store == load and cfg in (0, 20)):
            continue
        store_beat = 1 if store else 3 if width == 2 else 6
        load_beat = 1 if load else 3 if width == 2 else 6
        per_pair = (store_beat + fetch_penalty if mode & 1 else 0)
        per_pair += (1 + load_beat + fetch_penalty if mode & 2 else 0)
        key = (pairs, thumb, iwram, cfg, store, load, width, mode, alias)
        expected[key] = baseline + pairs * per_pair

if rows != expected:
    absent, extra = expected.keys() - rows.keys(), rows.keys() - expected.keys()
    wrong = [(key, expected[key], rows[key]) for key in expected.keys() & rows.keys()
             if rows[key] != expected[key]]
    raise SystemExit(f"mixed-prefix mismatch: absent={list(absent)[:5]}, extra={list(extra)[:5]}, wrong={wrong[:5]}")
print(f"PASS {len(expected)} exact stock prefix timings, including {sum(key[-1] for key in expected)} store-to-load alias controls")
