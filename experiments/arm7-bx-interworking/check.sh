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
"${arm}nm" guest.elf > symbols
python3 - <<'PY'
from pathlib import Path
def words(p):return [int(n,16) for n in Path(p).read_text().split()]
symbols={name:int(value,16) for value,_,name in (r.split() for r in Path('symbols').read_text().splitlines())}
pc=lambda sym,delta:symbols[sym]+delta
assert symbols["t_odd"]%4==symbols["t_bridge"]%4==2 and symbols["t_word"]%4==0
assert symbols["a_same"]%4==symbols["a_explicit"]%4==symbols["a_resume"]%4==0
expected=[0xe1234abc,pc('t_odd_pc',4),0xa00000df,0x8521ed0f,pc('t_word_pc',4),0x109c4fab,
          pc('t_bridge_pc',4),0xa00000df,0x67045219,0xdb72059c,pc('a_same_pc',8),0xa00000df]
assert words('jvm.txt')==words('ref.txt')==expected,(words('ref.txt'),expected)
print('PASS: legal ARM/Thumb BX tags, state transitions, PC markers and flags')
PY
