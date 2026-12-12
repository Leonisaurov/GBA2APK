#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
: "${ARM_PREFIX:?absolute arm-none-eabi- GNU tools prefix}" "${MGBA_CORE:?trusted mGBA 0.10.5 libretro}"
layout="$here/../compiler-holdout-memmove/layout.ld"
temp=$(mktemp -d); trap 'rm -rf "$temp"' EXIT
for count in 48 96; do for t in 0 1; do for i in 0 1; do for c in 0 0x4 0x10 0x14; do
 for target in 0 1 2 3; do for width in 2 4; do
  if [[ $target == 0 && $width == 4 ]]; then continue; fi
  "${ARM_PREFIX}as" --defsym "OPS=$count" --defsym "T32=$t" --defsym "WRAM=$i" --defsym "CFG=$c" --defsym "TARGET=$target" --defsym "WIDTH=$width" "$here/boot.s" -o "$temp/boot.o"
  "${ARM_PREFIX}ld" -T "$layout" "$temp/boot.o" -o "$temp/probe.elf"
  "${ARM_PREFIX}objcopy" -O binary "$temp/probe.elf" "$temp/probe.gba"
  ticks=$(python3 "$here/reference.py" "$MGBA_CORE" "$temp/probe.gba" "$target" "$width" "$i")
  printf '%s,%s,%s,%s,%s,%s,%s\n' "$count" "$t" "$i" "$c" "$target" "$width" "$ticks"
 done; done
done; done; done; done
