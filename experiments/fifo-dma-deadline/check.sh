#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 1 ]] || { echo "Usage: $0 TRUSTED_MGBA_0.10.5_LIBRETRO" >&2; exit 2; }
source=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(realpath "${GBA2APK_ROOT:-$source/../..}")
core=$(realpath "$1")
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}; j="${JAVA_HOME:+$JAVA_HOME/bin/}"
if command -v "${j}javac" >/dev/null; then compiler=("${j}javac" --release 8)
else compiler=("${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8); fi
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT; cd "$d"
for h in 128 480 512 768 1024 1280 1536; do
 "${arm}as" --defsym slow_clock=0 --defsym horizon=$h "$source/guest.s" -o "$h.o"
 "${arm}ld" -Ttext 0x08000000 "$h.o" -o "$h.elf"
 "${arm}objcopy" -O binary "$h.elf" "$h.gba"
 timeout 15s python3 "$source/deadline-ref.py" "$core" "$h.gba" > "$h.ref"
 timeout 15s node "$root/tools/recompiler.js" "$h.gba" 80 --java-dir "gen-$h" --profile "$root/tools/profile-empty.json" --no-cartridge --cart-fetch-timing
 rm "$h.gba"
 timeout 40s "${compiler[@]}" -d "clazz-$h" "gen-$h/"*.java "$root/java/src/com/gba2apk/game/"*.java "$source/ActiveFifoProbe.java"
 GBA2APK_REQUIRE_DETACHED=1 timeout 15s "${j}java" -cp "clazz-$h" com.gba2apk.game.ActiveFifoProbe > "$h.jvm"
done
timeout 40s "${compiler[@]}" -cp "clazz-1536" -d "clazz-1536" "$root/java/tests/Headless.java" "$source/SnapshotProbe.java"
timeout 15s "${j}java" -cp "clazz-1536" com.gba2apk.game.SnapshotProbe "$d/partial.checkpoint"
python3 - <<'PY'
from pathlib import Path
def row(h,tag,bases):
    a=Path(f'{h}.{tag}').read_text().split()
    return tuple(int(s,b) for s,b in zip(a,bases))
print('horizon | mGBA TM2 / transferred / PCM peak | JVM TM2 / transferred / reads / PCM peak')
for h,expected_ref in ((128,0),(480,0),(512,16),(768,16),(1024,16),(1280,16),(1536,32)):
    start,clock,stamp,peak,cursor=row(h,'ref',(16,16,16,10,16))
    jstart,jclock,jstamp,jbytes,jreads,jpeak=row(h,'jvm',(10,10,16,10,10,10))
    print(h,clock,cursor-0x03001000,peak,jclock,jbytes,jreads,jpeak)
    assert start==jstart==32 and stamp==jstamp==0x7c592ab1
    assert h<=clock<=h+32 and h<=jclock<=h+32
    assert cursor-0x03001000==expected_ref and jbytes>=0 and jreads==jbytes//4
    assert (peak!=0)==(jpeak!=0)==(h>=1024)
print('PASS: sample onset and DMA source cursor match mGBA in seven windows')
PY
