#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 2 ]] || { echo "$0 MGBA_0_10_5_CORE SCRATCH_DIRECTORY" >&2; exit 2; }
printf "%s  %s\n" 1ebfd9fe60ead75a5f949b617775a38febffd0cc13ac4f0eef14ab9cc1b6602f "$1" | sha256sum -c -
self=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(realpath "$self/../..")
d=$(mktemp -d "$2/screenentry.XXXXXX"); trap 'rm -rf "$d"' EXIT
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}; j="${JAVA_HOME:+$JAVA_HOME/bin/}"
python3 "$self/expected.py" "$d"
for n in 0 1 2; do
 wrap=1; poison=1
 if ((n==0)); then wrap=0; fi
 if ((n==2)); then poison=0; fi
 "${arm}as" --defsym "wrap=$wrap" --defsym "poison=$poison" "$self/guest.s" -o "$d/in.o"
 "${arm}ld" -Ttext 0x08000000 "$d/in.o" -o "$d/in.elf"
 "${arm}objcopy" -O binary "$d/in.elf" "$d/in.gba"
 timeout 15s python3 "$root/tools/tests/compare_mgba.py" "$1" "$d/in.gba" "$d/e$n.ppm" --frames 4 --rgb5
 timeout 25s node "$root/tools/recompiler.js" "$d/in.gba" 60 --java-dir "$d/gen$n" --profile "$root/tools/profile-empty.json" --no-cartridge
 rm "$d/in.gba"
 timeout 40s "${j}javac" --release 8 -d "$d/cls$n" "$d/gen$n/"*.java "$root/java/src/com/gba2apk/game/"*.java "$root/java/tests/Headless.java"
 : >"$d/empty"
 GBA2APK_REQUIRE_DETACHED=1 GBA2APK_CAPTURE_DIR="$d/out$n" GBA2APK_CAPTURE_FROM=4 GBA2APK_CAPTURE_INTERVAL=4 \
   timeout 15s "${j}java" -Xmx256m -cp "$d/cls$n" com.gba2apk.game.Headless "$d/empty" --raw 4 >"$d/log$n"
 grep -qx 'GBA2APK_DETACHED_COMPLETE frames=4' "$d/log$n"
done
python3 - "$d" <<'PY'
from pathlib import Path
import sys
d=Path(sys.argv[1])
def read(path):
    h,w,m,b=path.read_bytes().split(b'\n',3)
    assert (h,w,m,len(b))==(b'P6',b'240 160',b'255',115200)
    return [tuple(k>>3 for k in b[i:i+3]) for i in range(0,len(b),3)]
exp=[read(d/f'e{n}.ppm') for n in (0,1,2)]
j=[read(d/f'out{n}/frame-0004.ppm') for n in (0,1,2)]
assert j==exp and j[1]==j[2]
assert j[1][8*240:16*240]==j[0][:8*240]
assert j[1][:8*240]!=j[0][:8*240]
assert j[0][8*240:16*240]!=j[1][8*240:16*240]
assert j[1][16*240:]==j[0][16*240:]
print('PASS logical row 63 to 0 wrap, mixed 4bpp/8bpp opacity; off-map canaries never rendered')
PY
