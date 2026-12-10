#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
if [[ $# != 1 ]]; then echo "Usage: $0 /path/to/trusted/mgba_libretro.so" >&2;exit 2;fi
core=$(realpath -e "$1")
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
base="${ARM_BINUTILS_PREFIX:-arm-none-eabi-}"
"${base}as" -mcpu=arm7tdmi "$root/tools/tests/pram-layer-scanline/fixture.s" -o "$d/fixture.o"
"${base}objcopy" -O binary "$d/fixture.o" "$d/fixture.gba"
python3 - "$d" <<'PY'
from pathlib import Path
import sys
d=Path(sys.argv[1])
for mode in ('transition','steady'):
    colors=bytearray()
    for y in range(160):
        for x in range(240):
            c=0x7800 if x&1 and (mode=='steady' or y>=41) else 0x1e if x&1 else 0
            if x<8 and (64<=y<72 or 112<=y<120):
                c=0x7c00 if mode=='steady' or y>=101 else 0x3c0
            for shift in (0,5,10):
                v=(c>>shift)&31
                colors.append(v*255//31)
    (d/(mode+'.ppm')).write_bytes(b'P6\n240 160\n255\n'+colors)
PY
python3 "$root/tools/tests/compare_mgba.py" "$core" "$d/fixture.gba" "$d/transition.ppm" --frames 3
python3 "$root/tools/tests/compare_mgba.py" "$core" "$d/fixture.gba" "$d/steady.ppm" --frames 4
node "$root/tools/recompiler.js" "$d/fixture.gba" 60 --java-dir "$d/gen" \
    --profile "$root/tools/profile-empty.json" --no-cartridge
"${j}javac" --release 8 -d "$d/classes" "$d/gen/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/Headless.java" "$root/java/tests/PramLayerHistoryProbe.java"
rm "$d/fixture.gba" "$d/fixture.o"; : > "$d/empty"
GBA2APK_CAPTURE_DIR="$d" GBA2APK_CAPTURE_INTERVAL=1 \
    "${j}java" -cp "$d/classes" com.gba2apk.game.Headless "$d/empty" --raw 4
python3 - "$d" <<'PYTHON'
from pathlib import Path
import sys
d=Path(sys.argv[1])
def pixels(path):
    header,shape,depth,data=path.read_bytes().split(b"\n",3)
    assert (header,shape,depth,len(data))==(b"P6",b"240 160",b"255",115200)
    return [tuple(x>>3 for x in data[at:at+3]) for at in range(0,len(data),3)]
assert pixels(d/"steady.ppm")==pixels(d/"frame-0004.ppm"), "stable frame RGB555 mismatch"
target=pixels(d/"transition.ppm")
misses=[]
for path in sorted(d.glob("frame-*.ppm")):
    misses.append(sum(x!=y for x,y in zip(target,pixels(path))))
print("transition RGB555 mismatches:",misses)
assert 0 in misses, "no frame preserves prior BG or OBJ PRAM entries"
print("PASS detached nonzero PRAM HBlank samples and stable end")
PYTHON
"${j}java" -cp "$d/classes" com.gba2apk.game.PramLayerHistoryProbe
