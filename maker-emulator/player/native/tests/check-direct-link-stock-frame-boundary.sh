#!/usr/bin/env bash
# Older upstream stock mGBA timing control only. This does not link Maker.
set -euo pipefail
cd "$(dirname "$0")"
: "${MGBA_STOCK_SOURCE:?Set source for upstream stock mGBA 26b7884}"
: "${MGBA_STOCK_BUILD:?Set matching trusted static build directory}"
pin=26b7884bc25a5933960f3cdcd98bac1ae14d42e2
[[ "$(git -C "$MGBA_STOCK_SOURCE" rev-parse HEAD)" == "$pin" ]] ||
    { echo "Expected older stock mGBA $pin (not the Maker pin)" >&2; exit 1; }
[[ -z "$(git -C "$MGBA_STOCK_SOURCE" status --porcelain --untracked-files=no)" ]] ||
    { echo "Stock checkout has tracked changes" >&2; exit 1; }
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
python3 - "$work/control.gba" <<'PY'
import struct
import sys

rom = bytearray(512)
struct.pack_into("<I", rom, 0, 0xea00002e)  # A32 branch to 0xC0
rom[0xa0:0xac] = b"LINK CONTROL"
rom[0xac:0xb0] = b"QALC"
rom[0xb0:0xb2] = b"00"
rom[0xb2] = 0x96
rom[0xbd] = (-0x19 - sum(rom[0xa0:0xbd])) & 255
# Set SIOCNT MULTI once. Then alternate RCNT between serial and GPIO.
code = (0xe59f0018, 0xe3a01a02, 0xe1c010b0, 0xe3a01000, 0xe1c010bc,
        0xe2211902, 0xeafffffc, 0xe1a00000, 0x04000128)
struct.pack_into("<9I", rom, 0xc0, *code)
with open(sys.argv[1], "wb") as fixture:
    fixture.write(rom)
PY
"${CC:-cc}" -std=c11 -D_GNU_SOURCE -DENABLE_VFS -DENABLE_DIRECTORIES -DM_CORE_GBA \
    -Wall -Wextra -Werror -I"$MGBA_STOCK_SOURCE/include" -I"$MGBA_STOCK_BUILD/include" \
    -c direct_link_stock_frame_boundary.c -o "$work/probe.o"
"${CC:-cc}" "$work/probe.o" "$MGBA_STOCK_BUILD/libmgba.a" -lm -o "$work/probe"
# Discard verbose stock SIO logging without storing millions of trace lines.
timeout 30 "$work/probe" "$work/control.gba" | grep -E '^(FIRST|RESULT)'
