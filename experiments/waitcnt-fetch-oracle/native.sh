#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
: "${ARM_PREFIX:?absolute arm-none-eabi- tool prefix}" "${MGBA_CORE:?trusted mGBA 0.10.5 libretro core}"
w=$(mktemp -d)
trap 'rm -rf "$w"' EXIT
layout="$here/../compiler-holdout-memmove/layout.ld"
for t in 0 1; do for r in 0 1; do for b in 0 1; do
 for cfg in 0 0x4 0x10 0x14 0x4000 0x4014; do
  "${ARM_PREFIX}as" --defsym "T32=$t" --defsym "WRAM=$r" --defsym "REFILL=$b" --defsym "CFG=$cfg" "$here/boot.s" -o "$w/boot.o"
  "${ARM_PREFIX}ld" -T "$layout" "$w/boot.o" -o "$w/cart.elf"
  "${ARM_PREFIX}objcopy" -O binary "$w/cart.elf" "$w/cart.gba"
  printf '%s,%s,%s,%s,%s\n' "$t" "$r" "$b" "$cfg" "$(python3 "$here/reference.py" "$MGBA_CORE" "$w/cart.gba")"
 done
done; done; done
