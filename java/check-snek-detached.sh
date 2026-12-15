#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")"/.. && pwd)
record=false
if [[ ${1-} == --record ]]; then record=true; shift; fi
[[ $# -ge 1 && $# -le 2 ]] || { echo "Uso: $0 [--record] snek.gba [mgba_libretro.so]" >&2; exit 2; }
rom=$(realpath -e "$1")
printf '953620b49cda0fd894922574128e930efc2c86234850d0e5ef0e714a186b6140  %s\n' "$rom" | sha256sum -c -
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
cp -- "$rom" "$tmp/input.gba"
node "$root/tools/recompiler.js" "$tmp/input.gba" 10000 --java-dir "$tmp/gen" \
    --profile "$root/tools/profile-empty.json" --typed-crt --no-cartridge --audit "$tmp/audit.json"
rm -- "$tmp/input.gba"
sources=("$tmp"/gen/*.java "$root"/java/src/com/gba2apk/game/*.java
    "$root/java/tests/SnekDetachedReplay.java" "$root/experiments/snek-restart-control/Probe.java")
if command -v "${j}javac" >/dev/null; then
    "${j}javac" --release 8 -d "$tmp/classes" "${sources[@]}"
else
    "${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -d "$tmp/classes" "${sources[@]}"
fi
"${j}java" -Xmx320m -XX:ActiveProcessorCount=1 -cp "$tmp/classes:$tmp/gen" com.gba2apk.game.SnekDetachedReplay "$tmp"
"${j}java" -Xmx320m -XX:ActiveProcessorCount=1 -cp "$tmp/classes:$tmp/gen" Probe
if [[ $# == 2 ]]; then
    python3 "$root/tools/tests/compare_mgba.py" "$2" "$rom" "$tmp/snek-120.ppm" --frames 120 --rgb5
    python3 "$root/tools/tests/compare_mgba.py" "$2" "$rom" "$tmp/snek-198.ppm" --frames 199 --rgb5 --keys '120:8,130:0'
fi

if "$record"; then
    witness="$root/experiments/snek-sram-record/Probe.java"
    if command -v "${j}javac" >/dev/null; then
        "${j}javac" -d "$tmp/record" "$witness"
    else
        "${j}java" -m jdk.compiler/com.sun.tools.javac.Main -d "$tmp/record" "$witness"
    fi
    for phase in produce reopen; do
        "${j}java" -Xmx320m -XX:ActiveProcessorCount=1 -cp "$tmp/record:$tmp/classes:$tmp/gen" \
            Probe "$tmp/earned.sav" "$tmp/control.sav" "$phase"
    done
    if [[ $# == 2 ]]; then
        # The pinned stock core reports a 32 KiB aperture for this fixture.
        # Refuse to discard any non-erased data from Java's 64 KiB binding.
        python3 - "$tmp" <<'PY_IN'
from pathlib import Path
import sys

root = Path(sys.argv[1])
for name in ("earned", "control"):
    data = (root / (name + ".sav")).read_bytes()
    if len(data) != 65536 or data[32768:] != bytes([255]) * 32768:
        raise SystemExit("Upper SRAM half is not erased")
    (root / (name + "-stock.sav")).write_bytes(data[:32768])
PY_IN
        for arm in earned control; do
            python3 "$root/tools/tests/compare_mgba.py" "$2" "$rom" "$tmp/stock-$arm" \
                --frames 240 --capture-frames 240 --keys '120:8,130:0' --save-file "$tmp/$arm-stock.sav"
        done
        python3 - "$tmp" <<'PY_FRAME'
from pathlib import Path
import sys

root = Path(sys.argv[1])
header = b"P6\n240 160\n255\n"

def rgb5(name):
    raw = (root / ("stock-" + name) / "frame-0240.ppm").read_bytes()
    if not raw.startswith(header) or len(raw) != len(header) + 240 * 160 * 3:
        raise SystemExit("Invalid stock frame")
    return bytes(value >> 3 for value in raw[len(header):])

earned, control = rgb5("earned"), rgb5("control")
diff = {(n // 3 % 240, n // 3 // 240) for n in range(0, len(earned), 3)
        if earned[n:n+3] != control[n:n+3]}
if diff != {(203, 4), (204, 4), (202, 8), (202, 9), (203, 10), (204, 10)}:
    raise SystemExit("Expected the saved record difference only in the HUD")
print("PASS stock mGBA reopened the Java SRAM and displayed the distinct records")
PY_FRAME
    fi
fi
