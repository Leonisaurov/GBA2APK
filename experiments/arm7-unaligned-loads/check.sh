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
data=bytes.fromhex('11 7f ff 80 12 56 aa 34')
def rotate(v,n):
    return ((v>>n)|(v<<(32-n))) & 0xffffffff
def signed(v,n):
    return v-(1<<n) if v>>(n-1) else v
pattern=[]
for i,b in enumerate(data):
    h=int.from_bytes(data[i&~1:(i&~1)+2],'little')
    w=int.from_bytes(data[i&~3:(i&~3)+4],'little')
    pattern.extend((b,signed(b,8),rotate(h,8*(i&1)),signed(b,8) if i&1 else signed(h,16),rotate(w,8*(i&3))))
assert [int(x,16) for x in Path('jvm.txt').read_text().split()]==[x&0xffffffff for x in pattern]*8
print('PASS: 320/320 exact ARM/Thumb offset, signedness, alignment and RAM-mirror load results')
PY
