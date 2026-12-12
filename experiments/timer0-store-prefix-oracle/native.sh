#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
: "${ARM_PREFIX:?absolute arm-none-eabi- GNU tools prefix}" "${MGBA_CORE:?trusted mGBA 0.10.5 libretro}"
layout="$here/../compiler-holdout-memmove/layout.ld"
temp=$(mktemp -d); trap 'rm -rf "$temp"' EXIT
for alias in 0 1; do for count in 24 48; do for t in 0 1; do for i in 0 1; do for c in 0 0x4 0x10 0x14; do
 for store in 0 1; do for load in 0 1; do for width in 2 4; do for mode in 0 1 2 3; do
  if [[ $mode == 0 && $store$load$width != 002 ]]; then continue; fi
  if [[ $mode == 1 && $load != 0 ]] || [[ $mode == 2 && $store != 0 ]]; then continue; fi
  if [[ $alias == 1 ]] && { [[ $count != 48 || $store != "$load" || $mode != 3 ]] || [[ $c != 0 && $c != 0x14 ]]; }; then continue; fi
  "${ARM_PREFIX}as" --defsym "ALIAS=$alias" --defsym "PAIRS=$count" --defsym "T32=$t" --defsym "WRAM=$i" --defsym "CFG=$c" --defsym "STORE_IWRAM=$store" --defsym "LOAD_IWRAM=$load" --defsym "WIDTH=$width" --defsym "MODE=$mode" "$here/boot.s" -o "$temp/boot.o"
  "${ARM_PREFIX}ld" -T "$layout" "$temp/boot.o" -o "$temp/probe.elf"
  "${ARM_PREFIX}objcopy" -O binary "$temp/probe.elf" "$temp/probe.gba"
  ticks=$(python3 "$here/reference.py" "$MGBA_CORE" "$temp/probe.gba" "$mode" "$width" "$i" "$alias")
  printf '%s,%s,%s,%s,%s,%s,%s,%s,%s,%s\n' "$count" "$t" "$i" "$c" "$store" "$load" "$width" "$mode" "$alias" "$ticks"
 done; done; done; done
done; done; done; done; done
