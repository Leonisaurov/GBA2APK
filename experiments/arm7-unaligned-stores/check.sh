#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 1 ]] || { echo "Usage: $0 TRUSTED_MGBA_0.10.5_LIBRETRO" >&2; exit 2; }
self=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(realpath "${GBA2APK_ROOT:-$self/../..}")
core=$(realpath "$1")
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}; j="${JAVA_HOME:+$JAVA_HOME/bin/}"
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT; cd "$d"
if command -v "${j}javac" >/dev/null; then compiler=("${j}javac" --release 8)
else compiler=("${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8); fi
"${arm}as" "$self/guest.s" -o guest.o
"${arm}ld" -Ttext 0x08000000 guest.o -o guest.elf
"${arm}objcopy" -O binary guest.elf guest.gba
timeout 15s python3 "$self/ref.py" "$core" guest.gba > ref.txt
timeout 30s node "$root/tools/recompiler.js" guest.gba 180 --java-dir generated --profile "$root/tools/profile-empty.json" --no-cartridge
rm guest.gba
timeout 40s "${compiler[@]}" -d classes generated/*.java "$root"/java/src/com/gba2apk/game/*.java "$self/Probe.java"
GBA2APK_REQUIRE_DETACHED=1 timeout 15s "${j}java" -cp classes com.gba2apk.game.Probe > jvm.txt
diff -u ref.txt jvm.txt
python3 - <<'PY'
from pathlib import Path
start=bytes.fromhex('11 22 33 44 55 66 77 88 99 aa bb cc dd ee ff 10')
pattern=[]
for offset in range(8):
    for width in (2,4):
        expected=bytearray(start)
        aligned=offset&~(width-1)
        expected[aligned:aligned+width]=(0xe2d1b4a3&((1<<(8*width))-1)).to_bytes(width,'little')
        pattern.extend(int.from_bytes(expected[i:i+4],'little') for i in range(0,16,4))
assert [int(x,16) for x in Path('jvm.txt').read_text().split()]==pattern*8
print('PASS: 512/512 exact ARM/Thumb unaligned store destination/canary words')
PY
