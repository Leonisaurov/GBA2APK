#!/usr/bin/env python3
import re
import sys
from pathlib import Path

if len(sys.argv) != 3:
    sys.exit("usage: check-signatures.py TAGGED_MAIN_C GENERATED_JAVA_DIR")
c = Path(sys.argv[1]).read_text(encoding="utf8")
gen = Path(sys.argv[2])

def method(file, name):
    text = (gen / file).read_text(encoding="utf8")
    start = re.search(r"static void " + name + r"\(Game g\) \{", text)
    if not start:
        sys.exit("missing method: " + file + ":" + name)
    return text[start.end():].split("\nstatic void ", 1)[0]

groups = {
    "author initializers/callers": (
        c, (r"u8 max_djump\s*=\s*1\s*;", r"bool can_shake\s*=\s*true\s*;",
            r"player_spawn_draw\([^)]*\)\s*\{\s*set_hair_color\(max_djump\)",
            r"if\s*\(can_shake && shake > 0\)\s*\{\s*camera\(-2-rndi\(5\),-2\+rndi\(5\)\)")
    ),
    "emitted byte +0": (
        method("JavaBlock4.java", "f47"),
        (r"R\[3\] = 0x30030ec;", r"R\[0\] = \(int\)g.rb\(\(R\[3\] \+ 0\)\)",
         r"R\[15\] = 0x08000fac")
    ),
    "emitted byte +1": (
        method("JavaBlock12.java", "f27"),
        (r"R\[3\] = 0x30030ec;", r"g.rb\(\(R\[3\] \+ 1\)\)",
         r"g.cond\(0x1\).*0x08005610")
    ),
    "emitted shake tail": (
        method("JavaBlock12.java", "f29") + method("JavaBlock12.java", "f30"),
        (r"g.imm\(5,0\).+?0x08005e84.+?g.imm\(5,0\).+?0x08005e84",)
    ),
}
for label, (text, signatures) in groups.items():
    for signature in signatures:
        if not re.search(signature, text, re.DOTALL):
            sys.exit("missing signature: " + label)
print("PASS source/emitted signatures only (not linked initializer bytes)")
