#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
if [[ $# != 1 ]]; then echo "Usage: $0 /path/to/trusted/mgba_libretro.so" >&2;exit 2;fi
core=$(realpath -e "$1")
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
base="${ARM_BINUTILS_PREFIX:-arm-none-eabi-}"
python3 - "$d" <<'PY'
from pathlib import Path
import sys
d=Path(sys.argv[1])
for geom in ('affine','indexed'):
    for case in ('off','transition','steady'):
        output=bytearray()
        for y in range(160):
            for x in range(240):
                c=0x1e
                if geom=='affine' and case=='transition' and 41<=y<101 and x&1:
                    c=0x03c0
                if (case=='transition' or (geom=='affine' and case=='steady')) and 64<=y<72 and 8<=x<16:
                    c=0x7800
                output.extend(((c>>s)&31)*255//31 for s in (0,5,10))
        (d/(f'{geom}-{case}.ppm')).write_bytes(b'P6\n240 160\n255\n'+output)
PY
failed=0
    for geom in affine indexed; do
bitmap=0; if [[ $geom == indexed ]]; then bitmap=1; fi
for flag in 0 1; do
        w="$d/$geom-$flag"; mkdir "$w"
        "${base}as" -mcpu=arm7tdmi --defsym BITMAP="$bitmap" --defsym CHANGE="$flag" "$root/tools/tests/affine-priority-raster/fixture.s" -o "$w/fixture.o"
        "${base}objcopy" -O binary "$w/fixture.o" "$w/fixture.gba"
        if ((flag)); then a=transition; b=steady; else a=off; b=off; fi
        python3 "$root/tools/tests/compare_mgba.py" "$core" "$w/fixture.gba" "$d/$geom-$a.ppm" --frames 3 --rgb5
        python3 "$root/tools/tests/compare_mgba.py" "$core" "$w/fixture.gba" "$d/$geom-$b.ppm" --frames 4 --rgb5
        node "$root/tools/recompiler.js" "$w/fixture.gba" 60 --java-dir "$w/gen" \
            --profile "$root/tools/profile-empty.json" --no-cartridge
        "${j}javac" --release 8 -d "$w/classes" "$w/gen/"*.java \
            "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/Headless.java"
        rm "$w/fixture.gba" "$w/fixture.o"; : > "$w/empty"
        GBA2APK_CAPTURE_DIR="$w" GBA2APK_CAPTURE_INTERVAL=1 \
            "${j}java" -cp "$w/classes" com.gba2apk.game.Headless "$w/empty" --raw 4
        if ! python3 - "$d/$geom-$a.ppm" "$d/$geom-$b.ppm" "$w" "$geom/$flag" <<'PYTHON'
from pathlib import Path
import sys
a,b,w=map(Path,sys.argv[1:4])
def pixels(path):
    head,size,depth,data=path.read_bytes().split(b'\n',3)
    assert (head,size,depth,len(data))==(b'P6',b'240 160',b'255',115200)
    return [tuple(v>>3 for v in data[j:j+3]) for j in range(0,len(data),3)]
def mismatch(reference,frame):
    return sum(x!=y for x,y in zip(pixels(reference),pixels(w/f"frame-{frame:04d}.ppm")))
diff2,diff4=mismatch(a,2),mismatch(b,4)
print(f"{sys.argv[4]} RGB555 mismatches: transition={diff2}, stable={diff4}")
if diff2 or diff4:
    sys.exit(1)
PYTHON
        then failed=1; fi
done
done
exit "$failed"
