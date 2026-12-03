#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd);root=$(cd "$here/../.." && pwd)
core=$(realpath -e "${1:?path to trusted mGBA libretro core required}")
node=${NODE_CMD:-node}; java=${JAVA_CMD:-java}; javac=${JAVAC_CMD:-javac}
arm=${ARM_BINUTILS_PREFIX:-arm-none-eabi-}
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
for x in packed-tile-pair-copy bgr555-partial-palette; do "$node" "$root/tools/tests/$x.js" "$d";done
"$node" "$root/experiments/multislot-bgr555/fixture.js" "$d" after
for i in 0 1 2 3 4; do
    boot=0x08000240; if [[ $i == 1 ]];then boot=0x080002b0;fi
    mixed=0; if [[ $i == 3 ]];then mixed=1;fi
    "${arm}as" -mcpu=arm7tdmi --defsym "BOOT=$boot" --defsym "MIXED=$mixed" "$here/payload.s" -o "$d/payload-$i.o"
    "${arm}objcopy" -O binary "$d/payload-$i.o" "$d/payload-$i.bin"
    "$node" "$here/carrier.js" "$d" "$i"
    echo "External oracle for palette case $i"
    python3 "$root/tools/tests/compare_mgba.py" "$core" "$d/visual-$i.gba" "$d/expected-$i.ppm" --frames 4 --stable 2 --rgb5
    mkdir "$d/run-$i"
    "$node" "$root/tools/recompiler.js" "$d/visual-$i.gba" 200 --java-dir "$d/gen-$i" \
       --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt
    "$javac" --release 8 -d "$d/classes-$i" "$d/gen-$i/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/Headless.java"
    rm "$d/visual-$i.gba"; : >"$d/empty"
    if [[ $i == 4 ]];then
        if "$java" -cp "$d/classes-$i" com.gba2apk.game.Headless "$d/empty" --raw 4 >"$d/rejected" 2>&1;then
            echo 'unsafe detached BG→OBJ constructor unexpectedly ran' >&2;exit 1
        fi
        grep -a 'lectura de cartucho no traducida: 0x8002240' "$d/rejected"
        echo 'PASS ordinary mGBA crosses physical seam; detached resource ownership refuses the same bulk transfer'
        continue
    fi
    GBA2APK_CAPTURE_DIR="$d/run-$i" GBA2APK_CAPTURE_INTERVAL=1 \
        "$java" -cp "$d/classes-$i" com.gba2apk.game.Headless "$d/empty" --raw 4
    python3 - "$d/expected-$i.ppm" "$d/run-$i/frame-0004.ppm" "$i" <<'PY'
from pathlib import Path
import sys
a,b=(Path(p).read_bytes().split(b'\n',3) for p in sys.argv[1:3])
assert a[:3]==b[:3]==[b'P6',b'240 160',b'255'] and len(a[3])==len(b[3])==115200
m=[k for k in range(38400) if any(a[3][3*k+c]>>3!=b[3][3*k+c]>>3 for c in range(3))]
print(f'case={sys.argv[3]} detached RGB5 mismatches={len(m)}/38400')
assert not m, (m[0],a[3][3*m[0]:3*m[0]+3],b[3][3*m[0]:3*m[0]+3])
PY
done
