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
data=bytes.fromhex('11 7f ff 80 12 56 aa 34 99 aa bb cc dd ee ff 10')
def ror32(v,n):
    return ((v>>n)|(v<<(32-n))) & 0xffffffff
pattern=[]
for offset in range(8):
    for kind in range(6):
        b=bytearray(data)
        width=(4,1,4,1,4,1)[kind]
        aligned=offset&~(width-1)
        if kind==4: old=0x5827c963 # EQ false
        else:
            old=ror32(int.from_bytes(b[aligned:aligned+width],'little'),8*(offset-aligned))
            b[aligned:aligned+width]=bytes.fromhex('a3 b4 d1 e2')[:width]
        pattern.extend([old,0xa00000df,*[int.from_bytes(b[i:i+4],'little') for i in range(0,16,4)]])
assert [int(x,16) for x in Path('jvm.txt').read_text().split()]==pattern*4
print('PASS: 192 distinct ARM SWP/SWPB cases; all 1152 result/canary/CPSR words match')
PY
