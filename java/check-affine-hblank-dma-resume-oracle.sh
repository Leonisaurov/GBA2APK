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
for split in 0 1; do
for ram in 0 1; do
for count in 0 1 4; do
    key=$split-$ram-$count
    "${arm}as" -mcpu=arm7tdmi --defsym "count=$count" --defsym "ram_destination=$ram" --defsym "split_poll=$split" "$source/affine-hblank-dma.s" -o "$d/sample.o"
    "${arm}objcopy" -O binary "$d/sample.o" "$d/sample.gba"
    python3 "$source/snapshot_mgba.py" "$1" "$d/sample.gba" >"$d/ref-$key"
    node "$root/tools/recompiler.js" "$d/sample.gba" 48 --java-dir "$d/g-$key" \
        --profile "$root/tools/profile-empty.json" --no-cartridge --cart-fetch-timing
    rm "$d/sample.gba" "$d/sample.o"
    "${compiler[@]}" -d "$d/c-$key" "$d/g-$key/"*.java \
        "$root"/java/src/com/gba2apk/game/*.java "$source/AffineHblankDmaResumeProbe.java"
    "${j}java" -cp "$d/c-$key" com.gba2apk.game.AffineHblankDmaResumeProbe > "$d/java-$key"
    "${j}java" -cp "$d/c-$key" com.gba2apk.game.AffineHblankDmaResumeProbe timed > "$d/timed-$key"
done
done
done
python3 - "$d" <<'PY'
from pathlib import Path
import sys
p = Path(sys.argv[1])
for split in (0, 1):
    for runtime in ("ref", "java", "timed"):
        for destination in (0, 1):
            rows = [[int(t, 16) for t in (p / f"{runtime}-{split}-{destination}-{n}").read_text().split()[:3]] for n in (0, 1, 4)]
            assert [row[1] & 256 for row in rows] == [0, 256, 256], (runtime, destination, rows)
            expected = [0, 0x100, 0x400] if destination else [0, 0, 0]
            assert [row[2] for row in rows] == expected, (runtime, destination, rows)
            timers = [row[0] for row in rows]
            label = "IWRAM" if destination else " BG2X"
            print(f"{runtime:>5} split={split} {label} timer after HBlank, 0/1/4 halfwords: {timers}; four minus one = {timers[2] - timers[1]}")
print("Observes CPU resumption, low RAM halfword and completion IF only; no pixel/fetch chronology or hardware parity.")
PY
