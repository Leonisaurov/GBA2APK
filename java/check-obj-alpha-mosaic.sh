#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
if [[ $# -lt 1 || $# -gt 2 ]]; then echo "Usage: $0 /path/to/trusted/mgba_libretro.so [author sprite-hmosaic PNG]" >&2;exit 2;fi
core=$(realpath -e "$1")
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
base="${ARM_BINUTILS_PREFIX:-arm-none-eabi-}"
"${base}as" -mcpu=arm7tdmi "$root/tools/tests/obj-alpha-mosaic/fixture.s" -o "$d/fixture.o"
"${base}objcopy" -O binary "$d/fixture.o" "$d/fixture.gba"
python3 - "$d" <<'PY'
from pathlib import Path
import sys
d=Path(sys.argv[1])
texture=((1,0,2,0,0,1,0,2),(2,0,1,0,0,0,1,2))
for extension in (False,True):
    colors=bytearray()
    for y in range(160):
        for x in range(240):
            back=0x1e if x&1 else 0
            top=0
            if 64<=y<72 and 9<=x<17:
                top=texture[y&1][x-9]
            if 112<=y<120 and 9<=x<(20 if extension else 17):
                top=texture[y&1][max(9,x&~3)-9]
            c=back if not top else (0x3c0,0x7800)[top-1] >> (0 if x&1 else 1)
            for shift in (0,5,10): colors.append(((c>>shift)&31)*255//31)
    (d/('extends.ppm' if extension else 'clips.ppm')).write_bytes(b'P6\n240 160\n255\n'+colors)
PY
# mGBA 0.10.5 extends the last complete phase; allow newer references to
# agree with clipping, but no arbitrary or silently tolerated divergence.
if python3 "$root/tools/tests/compare_mgba.py" "$core" "$d/fixture.gba" "$d/extends.ppm" --rgb5 --frames 4 --stable 2; then
    echo "Reference extends x17..19 for eight rows. Interior alpha/index and entire non-mosaic control exact."
else
    python3 "$root/tools/tests/compare_mgba.py" "$core" "$d/fixture.gba" "$d/clips.ppm" --rgb5 --frames 4 --stable 2
    echo "Reference clips at x17."
fi
if [[ $# == 2 ]]; then
    python3 - "$root" "$2" <<'PY'
from pathlib import Path
import runpy,sys
root,source=map(Path,sys.argv[1:])
ref=runpy.run_path(str(root/'tools/check-sprite-mosaic-frame.py'))['read_reference'](source)
for y,size in ((42,5),(62,7)):
    assert ref[y*240+71]!=(0,0,0) and 72%size
    assert all(ref[y*240+x]==(0,0,0) for x in range(72,72+size-72%size))
print("Pinned author image: opaque mosaic clips mid-block at x72 in two distinct sizes.")
PY
fi
node "$root/tools/recompiler.js" "$d/fixture.gba" 60 --java-dir "$d/gen" --profile "$root/tools/profile-empty.json" --no-cartridge
"${j}javac" --release 8 -d "$d/classes" "$d/gen/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/Headless.java"
rm "$d/fixture.gba" "$d/fixture.o"; : > "$d/empty"
GBA2APK_CAPTURE_DIR="$d" GBA2APK_CAPTURE_INTERVAL=1 \
    "${j}java" -cp "$d/classes" com.gba2apk.game.Headless "$d/empty" --raw 4
python3 - "$d" <<'PY'
from pathlib import Path
import sys
d=Path(sys.argv[1])
def pixels(name):
    head,shape,depth,data=(d/name).read_bytes().split(b'\n',3)
    assert (head,shape,depth,len(data))==(b'P6',b'240 160',b'255',115200)
    return [tuple(v>>3 for v in data[n:n+3]) for n in range(0,len(data),3)]
clip,extend,jvm=map(pixels,('clips.ppm','extends.ppm','frame-0004.ppm'))
assert jvm==clip
assert [p for p,(a,b) in enumerate(zip(clip,extend)) if a!=b]==[240*y+x for y in range(112,120) for x in range(17,20)]
print("PASS detached 38400 RGB555 pixels; alternative model differs solely at 24 OBJ edge pixels.")
PY
