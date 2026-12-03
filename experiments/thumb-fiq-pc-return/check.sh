#!/usr/bin/env bash
set -Eeuo pipefail
self=$(cd -- "$(dirname -- "$0")" && pwd)
root=$(realpath "${GBA2APK_ROOT:-$self/../..}")
core=$(realpath "$2")
d=$(mktemp -d "$1/thumb-fiq-pc.XXXXXX");trap 'rm -rf "$d"' EXIT
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-};j="${JAVA_HOME:+$JAVA_HOME/bin/}"
if command -v "${j}javac" >/dev/null;then compiler=("${j}javac" --release 8)
else compiler=("${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8);fi
for mode in 0 1; do
 mkdir "$d/$mode";cd "$d/$mode"
 "${arm}as" --defsym "variant=$mode" "$self/guest.s" -o guest.o
 "${arm}ld" -Ttext 0x08000000 guest.o -o guest.elf
 "${arm}objcopy" -O binary guest.elf guest.gba
 "${arm}nm" guest.elf > symbols
 timeout 15s python3 "$root/experiments/arm7-bx-interworking/ref.py" "$core" guest.gba > ref.txt
 timeout 25s node "$root/tools/recompiler.js" guest.gba 120 --java-dir gen --profile "$root/tools/profile-empty.json" --no-cartridge
 rm guest.gba
 timeout 35s "${compiler[@]}" -d classes gen/*.java "$root"/java/src/com/gba2apk/game/*.java "$root/experiments/arm7-bx-interworking/Probe.java"
 GBA2APK_REQUIRE_DETACHED=1 timeout 15s "${j}java" -cp classes com.gba2apk.game.Probe > jvm.txt
 diff -u ref.txt jvm.txt
done
python3 - "$d" <<'PY'
from pathlib import Path
import sys
d=Path(sys.argv[1])
for i in (0,1):
    p=d/str(i)
    symbols={n:int(v,16) for v,_,n in (s.split() for s in (p/'symbols').read_text().splitlines())}
    resume=symbols['thumb_resume']
    want=[0x18,0x29,0x03007200,resume+(0 if i else 4),0xa00000ff,0x81,0x92,0xa7,0x03007400,0x2b,0x11,0]
    got=[int(v,16) for v in (p/'jvm.txt').read_text().split()]
    assert got==want,(got,want)
print('PASS ARM FIQ arithmetic PC returns restore Thumb SYS flags/banks from SPSR, not from LR tag')
PY
