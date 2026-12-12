#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
: "${JNI_HEADERS:?JDK include directory}" "${MGBA_SOURCE:?pinned Maker mGBA source}" "${MGBA_HOST:?pinned static host build}"
test "$(git -C "$MGBA_SOURCE" rev-parse HEAD)" = 5013c5a96bc724178a7dcc2beac549a86068a828
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
src=../../player/native
cp "$src"/direct.c "$work/direct.c"
cp native/ereader-lab-owner.h direct-lab/queue-only.inc "$work/"
python3 direct-lab/stage.py "$work/direct.c"
cp "$MGBA_SOURCE/src/gba/cart/ereader.c" "$work/hardened.c"
patch --silent "$work/hardened.c" < mgba-reader-bounds.patch
python3 - "$work" <<'PY'
from pathlib import Path
import struct, sys
where = Path(sys.argv[1])
for name, header in [('reader', b'PSAE'), ('ordinary', b'TST0')]:
    rom = bytearray(512)
    struct.pack_into('<I', rom, 0, 0xea00002e) # B 0xc0
    rom[0xac:0xb0], rom[0xb2] = header, 0x96
    # r0=KEYINPUT, r1=cart scanner control. Wait for A (active-low).
    # Then write SCAN and request the first scanline. Wait for B and lower SCAN.
    words = (0xe59f0034,0xe59f1034,0xe1d020b0,0xe3120001,0x1afffffc,
             0xe3a02010,0xe5c12000,0xe3a02000,0xe5c12001,
             0xe1d020b0,0xe3120002,0x1afffffc,0xe3a02000,0xe5c12000,0xeafffffe,
             0x04000130,0x0e00ffb0)
    struct.pack_into('<'+'I'*len(words),rom,0xc0,*words)
    (where/(name+'.gba')).write_bytes(rom)
PY
for mode in baseline guarded; do
extra=()
if [[ "$mode" == baseline ]]; then extra=(-DEREADER_PENDING_ONLY_BASELINE); fi
cc "${extra[@]}" -std=gnu11 -D_GNU_SOURCE -DENABLE_VFS -DENABLE_DIRECTORIES -DM_CORE_GBA -DMAKER_LINK -DMAKER_COOP \
  -I"$JNI_HEADERS" -I"$JNI_HEADERS/linux" -I"$work" -I"$src" -I"$MGBA_SOURCE/include" -I"$MGBA_HOST/include" \
  direct-lab/check.c "$src/direct_link.c" "$work/hardened.c" "$MGBA_HOST/libmgba.a" -pthread -lm -o "$work/check"
if ! "$work/check" "$work/reader.gba" "$work/ordinary.gba" > "$work/log" 2>&1; then
  tail -30 "$work/log"
  exit 1
fi
grep '^PASS ' "$work/log"
rm -f -- "$work/reader.sav" "$work/ordinary.sav"
done
