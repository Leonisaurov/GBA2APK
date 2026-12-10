#!/usr/bin/env python3
"""Check textual evidence, not linked initializers or dynamic reachability."""
import re
import sys
from pathlib import Path

if len(sys.argv) != 4:
    sys.exit("usage: check-libgba-signatures.py MAIN_C LIBGBA_INPUT_C JAVABLOCK15")
main, lib, generated = [Path(arg).read_text(encoding="utf8") for arg in sys.argv[1:]]
delay = generated.split("static void f42(", 1)[1].split("static void f43(", 1)[0]
repeat = generated.split("static void f43(", 1)[1].split("static void f44(", 1)[0]

for label, text, patterns in (
    ("game callers", main, (r"scanKeys\(\);\s*kheld = keysHeld\(\);\s*kdown = keysDown\(\);",)),
    ("libgba reference", lib, (
        r"delay = 60, repeat = 30, count = 60",
        r"if \( Keys.Last != Keys.Held\) count = delay;",
        r"count--;.*count = repeat;\s*Keys.DownRepeat \|= Keys.Held;",
    )),
    ("lane +2", delay, (
        r"R\[3\] = 0x4000130;",
        r"R\[4\] = 0x30030ee;.*R\[2\] = \(int\)g.rb\(\(R\[4\] \+ 0\)\);.*g.wb\(\(R\[4\] \+ 2\), \(byte\)R\[2\]\);",
    )),
    ("lane +3", repeat, (
        r"g.rb\(\(R\[4\] \+ 2\)\).*g.imm\(1,0\).*g.cond\(0x1\).*g.rb\(\(R\[4\] \+ 1\)\);.*g.wb\(\(R\[4\] \+ 2\), \(byte\)R\[2\]\);.*g.wh\(\(R\[1\] \+ 8\)",
    )),
):
    if not all(re.search(pattern, text, re.DOTALL) for pattern in patterns):
        sys.exit("missing signature: " + label)
print("PASS libgba delay/repeat reader signatures (no linked-byte check)")
