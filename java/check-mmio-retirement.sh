#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# = 1 ]] || { echo "Usage: check-mmio-retirement.sh TRUSTED_MGBA_LIBRETRO" >&2;exit 2; }
p=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd); m=$(realpath "$1"); self="$p/java/tests/holdout"
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT; a=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}; j="${JAVA_HOME:+$JAVA_HOME/bin/}"
for irq in 0 1; do
 "${a}as" --defsym "use_irq=$irq" "$self/mmio-retirement.s" -o "$d/sample.o"
 "${a}ld" -Ttext 0x08000000 "$d/sample.o" -o "$d/sample.elf"
 "${a}objcopy" -O binary "$d/sample.elf" "$d/sample.gba"
 window=$("${a}nm" "$d/sample.elf"|awk '$3=="window"{print $1}')
 terminal=$("${a}nm" "$d/sample.elf"|awk '$3=="terminal"{print $1}')
 printf 'irq=%s ref: ' "$irq"
 timeout 15s python3 "$self/snapshot_mgba.py" "$m" "$d/sample.gba" | cut -d' ' -f1-3 | tee "$d/ref-$irq" 
 modes=(normal)
 if ((irq==0));then modes+=(retire);else modes+=(cuts);fi
 for mode in "${modes[@]}";do
  flags=()
  case "$mode" in retire) flags=(--cpu-checkpoints);; cuts) flags=(--cart-fetch-timing --irq-scalar-boundaries);;esac
  mkdir -p "$d/j-$mode-$irq"
  node "$p/tools/recompiler.js" "$d/sample.gba" 80 --java-dir "$d/j-$mode-$irq" --no-cartridge --profile "$p/tools/profile-empty.json" "${flags[@]}" >"$d/emitted-$mode-$irq.log" 2>&1 || { cat "$d/emitted-$mode-$irq.log";exit 1; }
 done
 rm "$d/sample.gba"
 for mode in "${modes[@]}";do
  "${j}javac" --release 8 -d "$d/c-$mode-$irq" "$d/j-$mode-$irq/"*.java "$p/java/src/com/gba2apk/game/"*.java "$self/MmioRetirementProbe.java"
  printf 'irq=%s %s: ' "$irq" "$mode"
  GBA2APK_REQUIRE_DETACHED=1 timeout 15s "${j}java" -cp "$d/c-$mode-$irq" com.gba2apk.game.MmioRetirementProbe "$mode" "$window" "$terminal" | tee "$d/java-$mode-$irq"
 done
done

python3 - "$d" <<'RESULT'
from pathlib import Path
import sys
d = Path(sys.argv[1])
def sample(name):
    a, b, c, *timestamps = (d/name).read_text().split()
    return (int(a,16), int(b,16), int(c,16), *(int(t) for t in timestamps))
r0 = sample("ref-0")
j0 = sample("java-normal-0")
jc = sample("java-retire-0")
assert r0[0] > 0 and r0[1:] == (0,0), r0
assert j0[:3] == (0,0,0) and j0[3] == j0[4] and j0[3] >= 0, j0
assert jc[:3] == (9,0,0) and jc[4]-jc[3] == 10, jc
r1 = sample("ref-1")
j1 = sample("java-normal-1")
js = sample("java-cuts-1")
assert (r1[0],r1[2]) == (10,1) and 0 < r1[1] < 10, r1
assert j1[:3] == (10,10,1) and j1[3] == j1[4] and j1[3] >= 0, j1
assert (js[0],js[2]) == (10,1) and 0 < js[1] < 10 and 0 <= js[3] < js[4], js
print("PASS: block-normal co-timestamps MMIO and defers IRQ; optional translated paths separate effects without claiming cycle parity")
RESULT
