#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd);root=$(cd "$here/../.." && pwd)
mode=${1:-after};core=${2:-}
node=${NODE_CMD:-node}; java=${JAVA_CMD:-java}; javac=${JAVAC_CMD:-javac}
arm=${ARM_BINUTILS_PREFIX:-arm-none-eabi-}
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
"${arm}as" -mcpu=arm7tdmi "$here/fixture.s" -o "$d/fixture.o"
"${arm}objcopy" -O binary "$d/fixture.o" "$d/fixture.gba"
"$node" "$here/prepare.js" "$d/fixture.gba" "$d" "$mode"
if [[ -n $core ]];then
  python3 "$root/tools/tests/compare_mgba.py" "$core" "$d/fixture.gba" "$d/page-0.ppm" --frames 7 --stable 2 --rgb5
  python3 "$root/tools/tests/compare_mgba.py" "$core" "$d/fixture.gba" "$d/page-1.ppm" --frames 7 --stable 2 --keys 4:001 --rgb5
fi
"$node" "$root/tools/recompiler.js" "$d/fixture.gba" 120 --profile "$root/tools/profile-empty.json" \
    --no-cartridge --java-dir "$d/program"
"$javac" --release 8 -d "$d/classes" "$d/program/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/Headless.java"
rm "$d/fixture.gba"; : >"$d/empty"
if [[ "$mode" == before ]];then
    if "$java" -cp "$d/classes" com.gba2apk.game.Headless "$d/empty" --raw 7 >"$d/fail" 2>&1;then
        echo 'baseline unexpectedly can read bitmap' >&2;exit 1
    fi
    grep -a 'lectura de cartucho no traducida: 0x8001000' "$d/fail"
    exit
fi
"$javac" --release 8 -cp "$d/classes" -d "$d/classes" "$here/GuardProbe.java"
"$java" -cp "$d/classes" com.gba2apk.game.GuardProbe
GBA2APK_CAPTURE_DIR="$d/captures" GBA2APK_CAPTURE_INTERVAL=1 GBA2APK_KEYS="4:001" \
    "$java" -cp "$d/classes" com.gba2apk.game.Headless "$d/empty" --raw 7
python3 - "$d" <<'PY'
from pathlib import Path
import sys
p=Path(sys.argv[1])
def image(f):
    a,b,c,data=(p/f).read_bytes().split(b'\n',3)
    assert (a,b,c,len(data))==(b'P6',b'240 160',b'255',115200)
    return data
for i,frames in enumerate(((3,4),(6,7))):
    a=image(f"page-{i}.ppm")
    for k in frames:
        b=image(f"captures/frame-{k:04}.ppm")
        bad=sum(any(a[n+c]>>3!=b[n+c]>>3 for c in range(3)) for n in range(0,len(a),3))
        print(f"Mode5 page {i} frame {k}: {bad}/38400 RGB5 mismatches")
        assert not bad
PY
