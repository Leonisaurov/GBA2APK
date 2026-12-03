#!/usr/bin/env bash
set -Eeuo pipefail
self=$(cd -- "$(dirname -- "$0")" && pwd)
root=$(realpath "${GBA2APK_ROOT:-$self/../..}")
core=$(realpath "$2")
d=$(mktemp -d "$1/thumb-callee.XXXXXX"); trap 'rm -rf "$d"' EXIT
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}; j="${JAVA_HOME:+$JAVA_HOME/bin/}"
if command -v "${j}javac" >/dev/null; then compiler=("${j}javac" --release 8)
else compiler=("${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8); fi
for mode in 0 1; do
 out="$d/$mode";mkdir "$out"; cd "$out"
 "${arm}as" --defsym "omit=$mode" "$self/guest.s" -o guest.o
 "${arm}ld" -Ttext 0x08000000 guest.o -o guest.elf
 "${arm}objcopy" -O binary guest.elf guest.gba
 timeout 15s python3 "$root/experiments/arm7-bx-interworking/ref.py" "$core" guest.gba > ref.txt
 timeout 25s node "$root/tools/recompiler.js" guest.gba 120 --java-dir generated --profile "$root/tools/profile-empty.json" --no-cartridge --audit audit.json
 rm guest.gba
 timeout 35s "${compiler[@]}" -d classes generated/*.java "$root"/java/src/com/gba2apk/game/*.java "$root/experiments/arm7-bx-interworking/Probe.java"
 GBA2APK_REQUIRE_DETACHED=1 timeout 15s "${j}java" -cp classes com.gba2apk.game.Probe > jvm.txt
 diff -u ref.txt jvm.txt
done
python3 - "$d" <<'PY'
from pathlib import Path
import sys
d=Path(sys.argv[1])
expected=[0x14,0x25,0x36,0x47,0x58,0x69,0x7a,0x8b,0x03007100,0x1f,0xb1,0xa2]
for m in (0,1):
 result=[int(w,16) for w in (d/str(m)/"jvm.txt").read_text().split()]
 want=expected.copy()
 if m: want[6]=3
 assert result==want,(m,result,want)
print("PASS ARM to Thumb BL and back: real R4-R11/SP/mode witness, omitted R10 restore independently distinguished")
PY
