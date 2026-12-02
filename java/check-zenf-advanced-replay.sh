#!/usr/bin/env bash
# Opt-in holdout; no guest binaries, SRAM or screenshots are shipped.
set -Eeuo pipefail
umask 077
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
if [[ $# != 3 ]]; then
    echo "Usage: $0 /path/to/official/ZenF.gba /path/to/trusted/mgba_libretro.so 'absolute:detached:classpath'" >&2
    exit 2
fi
rom=$(realpath -e "$1"); core=$(realpath -e "$2"); classes=$3
sha=5622c454b8a03714eab09895e15d8768cf1d9b03ae2821c41892c39ec4bc1932
if [[ "$(sha256sum -- "$rom" | cut -d ' ' -f1)" != "$sha" ]]; then
    echo "Unexpected ZenF release; use the pinned author-published input." >&2; exit 2
fi
d=$(mktemp -d); trap 'rm -rf -- "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
: > "$d/empty"
# The exact menu timings select a 29×20 board, start, move/mark, return,
# and Continue. Game SRAM is produced locally and discarded on exit.
setup='40:80,41:0,50:10,175:0,180:80,181:0,190:10,315:0,320:40,321:0,330:40,331:0,340:1,341:0,410:80,411:0,420:10,421:0,440:1,441:0,460:8,461:0,500:1,501:0'
# Cold Continue; move to the height-five tower; A then Right flattens.
# B switches to De-flatten, Right does nothing, Left undoes, B exits.
actions='35:40,36:0,40:1,41:0,80:10,81:0,90:10,91:0,110:80,111:0,120:80,121:0,150:1,151:0,180:10,181:0,210:2,211:0,240:10,241:0,270:20,271:0,300:2,301:0'
# Keep stronger caller settings (e.g. JAVA_HOME), but discard inherited
# snapshot/replay controls that could bypass the cold proof or emit files.
unset GBA2APK_RESUME GBA2APK_LOAD_SAVE GBA2APK_WRITE_SAVE GBA2APK_CAPTURE_DIR \
    GBA2APK_SNAPSHOT_DIR GBA2APK_SNAPSHOT_FRAMES GBA2APK_SNAPSHOT_INTERVAL \
    GBA2APK_COVERAGE_FILE GBA2APK_VERIFY_AUDIO
export GBA2APK_REQUIRE_DETACHED=1
GBA2APK_KEYS="$setup" GBA2APK_WRITE_SAVE="$d/seed.sav" \
    "${j}java" -cp "$classes" com.gba2apk.game.Headless "$d/empty" --raw 550 >"$d/setup.log"
test "$(wc -c < "$d/seed.sav")" -eq 65536
GBA2APK_KEYS="$actions" GBA2APK_LOAD_SAVE="$d/seed.sav" \
    GBA2APK_CAPTURE_INTERVAL=10 GBA2APK_CAPTURE_DIR="$d/jvm" \
    "${j}java" -cp "$classes" com.gba2apk.game.Headless "$d/empty" --raw 320 >"$d/actions.log"
python3 - "$d/jvm" <<'PY'
from pathlib import Path
import sys
p=Path(sys.argv[1])
def region(frame):
    h,shape,depth,pix=(p/f"frame-{frame:04d}.ppm").read_bytes().split(b"\n",3)
    assert (h,shape,depth,len(pix))==(b"P6",b"240 160",b"255",115200)
    # Three neighbor-cell interior pixels, avoiding cursor arrow overlays.
    return [tuple(v>>3 for v in pix[3*(240*y+x):3*(240*y+x)+3])
            for x,y in ((40,25),(41,25),(42,26))]
before=region(140)
assert region(160)==before, "select changed the neighbor before the action"
after=region(190)
assert before!=after and all(r==g==b for r,g,b in before), "flatten did not fill the empty neighbor"
assert all(r!=g for r,g,b in after), "neighbor did not acquire a tower color"
assert region(220)==region(250)==after, "switch mode or invalid-direction negative altered the board"
assert region(280)==region(310)==before, "unflatten/exit did not restore the neighbor"
print("PASS tower neighbor: selected, filled, unchanged on wrong direction, restored")
PY
# Reference starts with the exact same SRAM; random new boards are not
# compared across cores. Two late captures allow one explicit phase frame,
# but always require equality for the full image, not a masked cursor.
cp -- "$rom" "$d/reference.gba"
for frame in 70 140 160 190 220 250 280 310; do
    printf -v ppm '%s/jvm/frame-%04d.ppm' "$d" "$frame"
    matched=0
    choices=("$frame")
    if ((frame==280 || frame==310)); then choices+=("$((frame+1))"); fi
    for sample in "${choices[@]}"; do
        ks=$(awk -v n="$sample" 'BEGIN {FS=":"; ORS=""} ($1 < n) {if(sep)print ","; print $0; sep=1}' <<< "${actions//,/$'\n'}")
        if python3 "$root/tools/tests/compare_mgba.py" "$core" "$d/reference.gba" "$ppm" \
                --rgb5 --save-file "$d/seed.sav" --keys "$ks" --frames "$sample" >"$d/ref-$sample.log" 2>&1; then
            printf 'PASS ZenF advanced: JVM %d / mGBA %d, 38400 RGB5 pixels\n' "$frame" "$sample"
            matched=1; break
        fi
    done
    if ((!matched)); then cat "$d/ref-${choices[-1]}.log" >&2; exit 1; fi
done
