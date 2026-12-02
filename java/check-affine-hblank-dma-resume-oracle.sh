#!/usr/bin/env bash
# Diagnostic only: timer on CPU resumption can detect batching but not pixel fetch order.
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
[[ $# == 1 ]] || { echo "Usage: $0 /path/to/trusted/mgba_libretro.so" >&2;exit 2; }
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
arm="${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}"
if command -v "${j}javac" >/dev/null; then compiler=("${j}javac" --release 8)
else compiler=("${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8); fi
source="$root/java/tests/holdout"
for count in 0 1 4; do
    "${arm}as" -mcpu=arm7tdmi --defsym "count=$count" "$source/affine-hblank-dma.s" -o "$d/sample.o"
    "${arm}objcopy" -O binary "$d/sample.o" "$d/sample.gba"
    python3 "$source/snapshot_mgba.py" "$1" "$d/sample.gba" >"$d/ref-$count"
    node "$root/tools/recompiler.js" "$d/sample.gba" 48 --java-dir "$d/g-$count" \
        --profile "$root/tools/profile-empty.json" --no-cartridge --cart-fetch-timing
    rm "$d/sample.gba" "$d/sample.o"
    "${compiler[@]}" -d "$d/c-$count" "$d/g-$count/"*.java \
        "$root"/java/src/com/gba2apk/game/*.java "$source/AffineHblankDmaResumeProbe.java"
    "${j}java" -cp "$d/c-$count" com.gba2apk.game.AffineHblankDmaResumeProbe > "$d/java-$count"
done
python3 - "$d" <<'PY'
from pathlib import Path
import sys
p = Path(sys.argv[1])
for runtime in ("ref", "java"):
    rows = [[int(t, 16) for t in (p / f"{runtime}-{n}").read_text().split()[:2]] for n in (0, 1, 4)]
    assert [row[1] & 256 for row in rows] == [0, 256, 256], (runtime, rows)
    timers = [row[0] for row in rows]
    print(f"{runtime:>4} timer after HBlank, 0/1/4 halfwords: {timers}; four minus one = {timers[2] - timers[1]}")
print("Observes CPU resumption and completion IF only; no pixel/fetch chronology or hardware parity.")
PY
