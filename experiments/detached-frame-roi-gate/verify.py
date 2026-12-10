#!/usr/bin/env python3
"""Validate anchored RGB555 pixels in already-produced detached replay artifacts."""
import argparse
import json
import re
from pathlib import Path

W, H = 240, 160
HEADER = b"P6\n240 160\n255\n"
READY = "GBA2APK_DETACHED_READY"
COMPLETE = re.compile(r"GBA2APK_DETACHED_COMPLETE frames=([1-9][0-9]*)")
FRAME = re.compile(r"FRAME ([1-9][0-9]*) PC=[0-9a-fA-F]{8}(?: |$)")
NAME = re.compile(r"[A-Za-z0-9_.-]{1,50}")


def require(test, message):
    if not test:
        raise ValueError(message)


def load_capture(path):
    with path.open("rb") as f:
        cap = f.read(len(HEADER) + W * H * 3 + 1)
    require(cap.startswith(HEADER) and len(cap) == len(HEADER) + W * H * 3,
            "capture must be the exact Headless 240x160 P6 format")
    # Independent mGBA/Java expand five-bit channels to eight bits differently.
    return bytes(v >> 3 for v in cap[len(HEADER):])


def validate_log(path, frame, case):
    with path.open("rb") as f:
        log = f.read(16 * 1024 * 1024 + 1)
    require(len(log) <= 16 * 1024 * 1024, f"{case}: replay log too large")
    lines = log.decode("utf-8").splitlines()
    ready = [i for i, line in enumerate(lines) if line == READY]
    stops = [(i, int(m[1])) for i, line in enumerate(lines) if (m := COMPLETE.fullmatch(line))]
    require(len(ready) == 1 and len(stops) == 1, f"{case}: need exactly one READY and COMPLETE")
    stop, total = stops[0]
    require(frame <= total <= 12000 and ready[0] < stop, f"{case}: incomplete or invalid range")
    seen = [(i, int(m[1])) for i, line in enumerate(lines) if (m := FRAME.match(line))]
    require(len(seen) == total and all(i > ready[0] and i < stop and n == want
                                     for want, (i, n) in enumerate(seen, 1)),
            f"{case}: missing, duplicated or unordered completed FRAME marker")
    require(not any(line.startswith(("Exception in thread ", "Error: ", "FAIL ")) for line in lines),
            f"{case}: replay diagnostic indicates failure")


def read_plan(path):
    with path.open("rb") as f:
        data = f.read(65537)
    require(len(data) <= 65536, "plan too large")
    plan = json.loads(data)
    require(isinstance(plan, dict) and set(plan) == {"frame", "anchors"}, "invalid plan")
    frame, anchors = plan["frame"], plan["anchors"]
    require(type(frame) is int and 1 <= frame <= 12000, "invalid frame")
    require(isinstance(anchors, list) and 1 <= len(anchors) <= 64, "invalid anchors")
    names = set()
    excludes_control = False
    for a in anchors:
        required = {"name", "box", "min_delta"}
        allowed = required | {"max_positive_error", "max_control_error"}
        require(isinstance(a, dict) and required <= set(a) <= allowed, "invalid anchor")
        name, box, delta = a["name"], a["box"], a["min_delta"]
        require(isinstance(name, str) and NAME.fullmatch(name) and name not in names, "invalid anchor name")
        names.add(name)
        require(isinstance(box, list) and len(box) == 4 and all(type(v) is int for v in box),
                f"{name}: invalid box")
        x, y, w, h = box
        require(0 <= x < W and 0 <= y < H and 0 < w <= W-x and 0 < h <= H-y, f"{name}: box out of bounds")
        for bound in (delta, a.get("max_positive_error", 0), a.get("max_control_error", 0)):
            require(type(bound) is int and 0 <= bound <= w*h, f"{name}: invalid pixel bound")
        excludes_control |= delta > 0
    require(excludes_control, "at least one anchor must distinguish active vs control")
    return frame, anchors


def mismatches(a, b, box):
    x, y, w, h = box
    total = 0
    for row in range(y, y+h):
        left = 3*(row*W+x)
        right = left+3*w
        if a[left:right] != b[left:right]:
            total += sum(a[i:i+3] != b[i:i+3] for i in range(left, right, 3))
    return total


def check(plan, positive, control, reference, control_reference, positive_log, control_log):
    frame, anchors = read_plan(plan)
    validate_log(positive_log, frame, "positive")
    validate_log(control_log, frame, "control")
    filename = f"frame-{frame:04d}.ppm"
    positive = load_capture(positive / filename)
    control = load_capture(control / filename)
    reference = load_capture(reference / filename)
    control_reference = load_capture(control_reference / filename)
    report = []
    for a in anchors:
        name, box = a["name"], a["box"]
        p = mismatches(positive, reference, box)
        c = mismatches(control, control_reference, box)
        delta = mismatches(positive, control, box)
        require(p <= a.get("max_positive_error", 0), f"{name}: positive reference differs ({p} pixels)")
        require(c <= a.get("max_control_error", 0), f"{name}: control reference differs ({c} pixels)")
        require(delta >= a["min_delta"], f"{name}: insufficient active/control delta ({delta} pixels)")
        report.append(dict(name=name, positive_errors=p, control_errors=c, delta=delta))
    return dict(frame=frame, anchors=report)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("plan", "positive", "control", "reference", "control-reference", "positive-log", "control-log"):
        parser.add_argument("--" + arg, type=Path, required=True)
    args = parser.parse_args()
    try:
        print(json.dumps(check(**vars(args)), sort_keys=True))
    except (OSError, ValueError, UnicodeError) as err:
        parser.exit(1, f"FAIL: {err}\n")


if __name__ == "__main__":
    main()
