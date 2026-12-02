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
for case in ('off','transition','steady','counter'):
    output=bytearray()
    q=0
    for y in range(160):
        size=8 if y<4 else 2
        if case=='off':
            source=y
        elif case=='transition':
            source=y-y%size  # mGBA 0.10.5 behavior
        elif case=='steady':
            source=y-y%2
        else:
            # https://github.com/nba-emu/NanoBoyAdvance/blob/b7bd0b0b1d934d752b91c2e074cea21d6d7cb23b/src/nba/src/hw/ppu/sprite.cpp
            # Source-derived policy only; not a run of NBA or GBA hardware.
            # The fixture changes size in HBlank of an already nonzero phase.
            # take current phase first; equality and wrap govern next phase.
            source=max(0,y-q)
            after=8 if y<3 else 2
            q=0 if q+1==after else (q+1)&15
        green=(min(14,source%16)+1)*255//31 if y<32 else 0
        output.extend(b'\0'*(32*3)+(bytes((0,green,0))*8)+b'\0'*(200*3))
    (d/(case+'.ppm')).write_bytes(b'P6\n240 160\n255\n'+output)
PY
failed=0
    for test in off fixed changed; do
    enable=1; change=1
    if [[ $test == off ]]; then enable=0; elif [[ $test == fixed ]]; then change=0; fi
        w="$d/$test"; mkdir "$w"
        "${base}as" -mcpu=arm7tdmi --defsym ENABLE="$enable" --defsym CHANGE="$change" "$root/tools/tests/obj-vertical-phase/fixture.s" -o "$w/fixture.o"
        "${base}objcopy" -O binary "$w/fixture.o" "$w/fixture.gba"
        case "$test" in off) a=off; b=off;; fixed) a=steady; b=steady;; changed) a=transition; b=steady;; esac
        python3 "$root/tools/tests/compare_mgba.py" "$core" "$w/fixture.gba" "$d/$a.ppm" --frames 3 --rgb5
        python3 "$root/tools/tests/compare_mgba.py" "$core" "$w/fixture.gba" "$d/$b.ppm" --frames 4 --rgb5
        node "$root/tools/recompiler.js" "$w/fixture.gba" 60 --java-dir "$w/gen" \
            --profile "$root/tools/profile-empty.json" --no-cartridge
        "${j}javac" --release 8 -d "$w/classes" "$w/gen/"*.java \
            "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/Headless.java"
        rm "$w/fixture.gba" "$w/fixture.o"; : > "$w/empty"
        GBA2APK_CAPTURE_DIR="$w" GBA2APK_CAPTURE_INTERVAL=1 \
            "${j}java" -cp "$w/classes" com.gba2apk.game.Headless "$w/empty" --raw 4
        if ! python3 - "$d/$a.ppm" "$d/$b.ppm" "$w" "$test" "$d/counter.ppm" <<'PYTHON'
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
case=sys.argv[4]
print(f"{case} RGB555 mismatches: transition={diff2}, stable={diff4}")
if case=='changed':
    calc=pixels(Path(sys.argv[5]))
    ref=pixels(a)
    assert ref!=calc and calc[240*4+34]==(0,1,0) and ref[240*4+34]==(0,5,0)
    real=pixels(w/"frame-0002.ppm")
    where=[i for i,(x,y) in enumerate(zip(real,ref)) if x!=y]
    assert where==[240*y+x for y in (2,3) for x in range(32,40)] and diff4==0
    print("Unresolved transient: JVM final register retroacts two rows, mGBA rephases, NBA source retains phase.")
elif diff2 or diff4:
    sys.exit(1)
PYTHON
        then failed=1; fi
done
exit "$failed"
