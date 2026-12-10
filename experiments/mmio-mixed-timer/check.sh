#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 1 ]] || { echo "Usage: $0 TRUSTED_MGBA_LIBRETRO" >&2; exit 2; }
core=$(realpath "$1")
baseline=${BASELINE_GBA2APK_ROOT:+$(realpath "$BASELINE_GBA2APK_ROOT")}
source=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(realpath "${GBA2APK_ROOT:-$source/../..}")
tool=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT; cd "$d"
if command -v "${j}javac" >/dev/null; then compiler=("${j}javac" --release 8)
else compiler=("${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8); fi
for row in mixed split stale noirq stale_mixed noirq_mixed wrong_dma; do
 isolate=0; stale=0; irq=1; dma=0x040000d4
 case $row in split) isolate=1;; stale) isolate=1; stale=1;; noirq) isolate=1; irq=0;; stale_mixed) stale=1;; noirq_mixed) irq=0;; wrong_dma) dma=0x040000d8;; esac
 "${tool}as" --defsym dma_addr=$dma --defsym isolate_tail=$isolate --defsym enable_timer_irq=$irq --defsym "overwrite_base=$stale" --defsym use_half=0 --defsym timer_base_arg=0x04000100 "$source/mixed-timer.s" -o "$row.o"
 "${tool}ld" -Ttext 0x08000000 "$row.o" -o "$row.elf"
 "${tool}objcopy" -O binary "$row.elf" "$row.gba"
 timeout 30s python3 "$root/java/tests/holdout/snapshot_mgba.py" "$core" "$row.gba" > "$row.reference"
 for mode in joined cut mixed_cut; do
  flags=(); if [[ "$mode" != joined ]]; then flags+=(--irq-timer-mmio-boundaries); fi
  if [[ "$mode" == mixed_cut ]]; then flags+=(--irq-mixed-timer-prefix); fi
  out="gen-$row-$mode"
  timeout 30s node "$root/tools/recompiler.js" "$row.gba" 90 --java-dir "$out" --no-cartridge --profile "$root/tools/profile-empty.json" --cart-fetch-timing "${flags[@]}"
  for tag in first_store start_timer last_store; do
   addr=$("${tool}nm" "$row.elf" | awk -v tag="$tag" '$3==tag{print $1}')
   key=$(printf 'case 0x%x:' "$((16#$addr|1))")
   if [[ ("$mode" != joined && ( "$row" == split || "$row" == noirq )) ||
         ("$mode" == mixed_cut && ( "$row" == mixed || "$row" == noirq_mixed )) ]]; then grep -Fq "$key" "$out/"JavaBlock*.java
   else ! grep -Fq "$key" "$out/"JavaBlock*.java; fi
  done
 done
 if [[ -n "$baseline" ]]; then
  for mode in joined cut; do
   flags=(); if [[ "$mode" == cut ]]; then flags+=(--irq-timer-mmio-boundaries); fi
   timeout 30s node "$baseline/tools/recompiler.js" "$row.gba" 90 --java-dir "baseline-$row-$mode" --no-cartridge --profile "$baseline/tools/profile-empty.json" --cart-fetch-timing "${flags[@]}"
   diff -rq "gen-$row-$mode" "baseline-$row-$mode"
  done
 fi
 for rowkey in stale stale_mixed wrong_dma; do
  if [[ "$row" == "$rowkey" ]]; then diff -rq "gen-$row-cut" "gen-$row-mixed_cut"; fi
 done
 rm "$row.gba"
 if [[ "$row" == mixed || "$row" == stale ]]; then diff -rq "gen-$row-joined" "gen-$row-cut"; fi
 for mode in joined cut mixed_cut; do
  out="gen-$row-$mode"; cls="cls-$row-$mode"; mkdir -p "$cls"
  timeout 40s "${compiler[@]}" -d "$cls" "$out/"*.java "$root/java/src/com/gba2apk/game/"*.java "$source/MixedTimerProbe.java"
  GBA2APK_REQUIRE_DETACHED=1 timeout 30s "${j}java" -cp "$cls" com.gba2apk.game.MixedTimerProbe "$dma" > "$row.$mode"
 done
done
python3 - <<'PY'
from pathlib import Path
def get(row,tool):
    result=tuple(int(s,16) for s in Path(f'{row}.{tool}').read_text().split()[:8])
    return (result[0]-2**32 if result[0]>>31 else result[0],
            result[1]-2**32 if result[1]>>31 else result[1],*result[2:])
data={(row,tool): get(row,tool) for row in ('mixed','split','stale','noirq','stale_mixed','noirq_mixed','wrong_dma') for tool in ('reference','joined','cut','mixed_cut')}
for (row,tool), result in data.items():
    print(row,tool,result)
    assert result[0]==-10 and result[5]==0x7c592ab1 and result[7]==0xa0000000, result
for row in ('mixed','split','stale','stale_mixed','wrong_dma'):
    r=data[row,'reference']
    assert -10<r[1]<0 and r[2:4]==(1,0) and r[6]==0xa0000000, r
    for mode in ('joined','cut','mixed_cut'):
        j=data[row,mode]
        expected=0 if (row=='split' and mode!='joined') or (row,mode)==('mixed','mixed_cut') else 0x80
        assert j[1]==-10 and j[2:4]==(1,expected) and j[6]==0xa0000000,j
for row in ('noirq','noirq_mixed'):
    for tool in ('reference','joined','cut','mixed_cut'):
        n=data[row,tool]
        assert n[1:4]==(0,0,0) and n[6]==0,n
print('PASS: mixed prefix executes once; isolated canonical tail recovers IRQ ordering and preserves NZCV; cycle parity not claimed')
PY
