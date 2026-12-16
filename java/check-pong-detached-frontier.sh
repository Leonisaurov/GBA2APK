#!/usr/bin/env bash
# Read-only author-published holdout. A PASS here means the known refusal
# and the stock positive control reproduced, not that Java can play Pong.
set -Eeuo pipefail
umask 077
r=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
[[ $# == 2 ]] || { echo "usage: $0 Pong-Homebrew-GBA.gba pinned-mgba-libretro.so" >&2; exit 2; }
rom=$(realpath -e -- "$1")
oracle=$(realpath -e -- "$2")
printf '%s  %s\n' 3c850319ddef6d237756dd64b85ddf3b75bf7c096feb2408ed1b2dd0a05a0158 "$rom" | sha256sum -c -
d=$(mktemp -d); trap 'rm -rf -- "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
cp -- "$rom" "$d/input.gba"
node "$r/tools/recompiler.js" "$d/input.gba" 10000 --profile "$r/tools/profile-empty.json" \
    --typed-crt --no-cartridge --audit "$d/audit.json" --java-dir "$d/gen"
rm -- "$d/input.gba"
if command -v "${j}javac" >/dev/null; then
    jc=("${j}javac" --release 8)
else
    jc=("${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8)
fi
"${jc[@]}" -d "$d/classes" "$d"/gen/*.java "$r"/java/src/com/gba2apk/game/*.java "$r/java/tests/Headless.java"
: >"$d/empty"
if env -u GBA2APK_KEYS -u GBA2APK_RESUME -u GBA2APK_LOAD_SAVE -u GBA2APK_WRITE_SAVE \
       GBA2APK_REQUIRE_DETACHED=1 "${j}java" -Xmx320m -XX:ActiveProcessorCount=1 -cp "$d/classes" \
       com.gba2apk.game.Headless "$d/empty" --raw 40 >"$d/jvm.log" 2>&1; then
    echo 'Pong passed the old startup frontier; test interactive Java before claiming playability.' >&2
    exit 1
fi
grep -Fxq 'GBA2APK_DETACHED_READY' "$d/jvm.log"
grep -Fq 'lectura de cartucho no traducida: 0x8001860' "$d/jvm.log"
! grep -q '^FRAME 1 ' "$d/jvm.log"
node "$r/tools/classify-detached-stop.js" "$d/jvm.log" "$d/audit.json" >"$d/classified.json"

# The original author binary is only read by stock mGBA after the Java run.
python3 "$r/tools/tests/compare_mgba.py" "$oracle" "$rom" "$d/menu" --frames 220 --capture-frames 220
python3 "$r/tools/tests/compare_mgba.py" "$oracle" "$rom" "$d/neutral" --frames 220 --capture-frames 220 \
    --keys '20:8,30:0'
python3 "$r/tools/tests/compare_mgba.py" "$oracle" "$rom" "$d/move" --frames 220 --capture-frames 220 \
    --keys '20:8,30:0,200:40'
python3 - "$d" "$rom" <<'PY'
from pathlib import Path
import json
import sys

root = Path(sys.argv[1])
hdr = b"P6\n240 160\n255\n"
def ppm(case):
    raw = (root / case / "frame-0220.ppm").read_bytes()
    assert raw.startswith(hdr) and len(raw) == len(hdr) + 240 * 160 * 3
    return raw[len(hdr):]

def left_blue_y(rgb):
    return sorted({i // 240 for i in range(240 * 160)
                   if i % 240 < 10 and rgb[3*i:3*i+3] == b"\x00\x00\xff"})

assert not left_blue_y(ppm("menu")), "idle title should not show the blue paddle"
assert left_blue_y(ppm("neutral")) == list(range(68, 92)), "Start should open the board"
assert left_blue_y(ppm("move")) == list(range(28, 52)), "Up should move the same paddle"
stop = json.loads((root / "classified.json").read_text())
assert (stop["classification"], stop["section"], stop["sourceOffset"]) == (
    "gnu-startup-source-unrepresented", "data", 0), stop
rows = json.loads((root / "audit.json").read_text())["gnuStartupWordCopies"]["rows"]
owners = {row["section"]: (row["bytes"], row["representedBytes"]) for row in rows}
assert owners == {"data": (2636, 0), "iwram": (184, 0), "ewram": (0, 0)}, owners
# These counts distinguish unsupported initialized payloads from the typed
# zero / local-pointer family. They do not infer semantics or grant ownership.
cart = Path(sys.argv[2]).read_bytes()
for name, expected in (("data", (129, 530, 0)), ("iwram", (0, 46, 0))):
    row, = (r for r in rows if r["section"] == name)
    offset, size, base = row["source"] - 0x08000000, row["bytes"], row["destination"]
    assert offset % 4 == size % 4 == 0 and 0 <= offset <= len(cart) - size
    words = [int.from_bytes(cart[i:i + 4], "little") for i in range(offset, offset + size, 4)]
    zeros = words.count(0)
    local = sum(base <= w < base + size and w % 4 == 0 for w in words)
    assert (zeros, len(words) - zeros, local) == expected, (name, zeros, local)
print("Pong holdout: nonzero initialized data and IWRAM are not local-pointer-only copies")
print("PASS known Pong frontier: stock moves the paddle; Java refuses an unrepresented GNU CRT source before frame 1")
PY
