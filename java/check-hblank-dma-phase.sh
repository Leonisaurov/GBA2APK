#!/usr/bin/env bash
# Same detached guest, 24 host-imposed starting phases; not a hardware oracle.
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
arm="${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}"
src="$root/java/tests/holdout"
for count in 1 4; do
  "${arm}as" -mcpu=arm7tdmi --defsym "count=$count" --defsym ram_destination=1 --defsym split_poll=0 \
    "$src/affine-hblank-dma.s" -o "$d/test.o"
  "${arm}objcopy" -O binary "$d/test.o" "$d/test.gba"
  node "$root/tools/recompiler.js" "$d/test.gba" 48 --java-dir "$d/g$count" \
    --profile "$root/tools/profile-empty.json" --no-cartridge --cart-fetch-timing
  rm "$d/test.gba" "$d/test.o"
  "${j}javac" --release 8 -d "$d/c$count" "$d/g$count/"*.java "$root/java/src/com/gba2apk/game/"*.java \
    "$src/HblankDmaPhaseProbe.java"
  "${j}java" -cp "$d/c$count" com.gba2apk.game.HblankDmaPhaseProbe >"$d/r$count"
done
python3 - "$d" <<'PY'
from pathlib import Path
import sys
root = Path(sys.argv[1])
rows = [[list(map(int,s.split())) for s in (root/f"r{n}").read_text().splitlines()] for n in (1,4)]
assert all([r[0] for r in series]==list(range(24)) for series in rows)
legacy, timed = [], []
for a,b in zip(*rows):
    assert a[2]==a[4]==0x100 and b[2]==b[4]==0x400
    legacy.append(b[1]-a[1])
    timed.append(b[3]-a[3])
assert legacy==[0]*24,legacy
# Guard the diagnostic mechanism, not absolute guest cycle counts, and
# allow a deliberate improvement to opt-in CPU timing to change phase.
assert min(timed)==0 and max(timed)==6 and 0<timed.count(6)<24,timed
print(f"PASS HBlank IWRAM phase control, four minus one: legacy {legacy}; timed {timed}")
PY
