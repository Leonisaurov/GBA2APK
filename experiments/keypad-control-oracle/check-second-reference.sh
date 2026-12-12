#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
: "${ARM_PREFIX:?GNU tool prefix}" "${MGBA_CORE:?local mGBA 0.10.5 libretro core}" "${VBAM_CORE:?local VBA-M libretro core}"
t=$(mktemp -d); trap 'rm -rf "$t"' EXIT
layout="$here/../compiler-holdout-memmove/layout.ld"
for thumb in 0 1; do for shift in 0 384; do for key in 1 2; do
  python3 "$here/fixture.py" "$thumb" "$shift" "$((key == 2))" wait-for-key > "$t/boot.s"
  "${ARM_PREFIX}as" "$t/boot.s" -o "$t/boot.o"
  "${ARM_PREFIX}ld" -T "$layout" "$t/boot.o" -o "$t/cart.elf"
  "${ARM_PREFIX}objcopy" -O binary "$t/cart.elf" "$t/cart.gba"
  v=$(python3 "$here/reference-vbam.py" "$VBAM_CORE" "$t/cart.gba" "$key")
  m=$(python3 "$here/reference.py" "$MGBA_CORE" "$t/cart.gba" "$key" wait-for-key)
  python3 - "$key" "$v" "$m" <<'PY_COMPARE'
import sys
key = int(sys.argv[1])
other = 3 ^ key
expected = [0x4000|key, 0x4000|key, 0xc000|key, 0xc000|key, 0xc003, 0xc000|key,
            0x8000|key, 0xc000|key, 0xc000|other, 0xc000, 0x4000, 0x4000|key]
for row, flags in zip(sys.argv[2:], ("000000000000", "110001000101")):
    want = [f"{0x3ff ^ key:04x}", *(f"{c:04x}:{f}" for c, f in zip(expected, flags)), "late:1"]
    assert row.split() == want, (row, want)
PY_COMPARE
done; done; done
echo 'PASS 8 authored carts: distinct immediate KEYCNT IRQ models, matched positive next-VBlank request'
