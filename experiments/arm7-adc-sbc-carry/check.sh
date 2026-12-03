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
python3 "$self/make.py" guest.s expected.txt marks
read -r start end n < marks
"${arm}as" guest.s -o guest.o
"${arm}ld" -Ttext 0x08000000 guest.o -o guest.elf
"${arm}objcopy" -O binary guest.elf guest.gba
timeout 15s python3 "$self/ref.py" "$core" guest.gba marks > ref.txt
timeout 30s node "$root/tools/recompiler.js" guest.gba 500 --java-dir generated --profile "$root/tools/profile-empty.json" --no-cartridge
rm guest.gba
timeout 40s "${compiler[@]}" -d classes generated/*.java "$root"/java/src/com/gba2apk/game/*.java "$self/Probe.java"
GBA2APK_REQUIRE_DETACHED=1 timeout 15s "${j}java" -cp classes com.gba2apk.game.Probe "$n" > jvm.txt
python3 - <<'PY'
from pathlib import Path
expected=[x.split() for x in Path('expected.txt').read_text().splitlines()]
ref=Path('ref.txt').read_text().split()
jvm=Path('jvm.txt').read_text().split()
assert 2*len(expected)==len(ref)==len(jvm)
bad=[]
for i,(case,v,flags) in enumerate(expected):
    r=ref[2*i:2*i+2]; j=jvm[2*i:2*i+2]
    if r!=[v,flags] or j!=[v,flags]:bad.append((case,[v,flags],r,j))
for row in bad[:30]: print(*row)
assert not bad,f'{len(bad)} mismatch(es)'
print(f'PASS: {len(expected)} ADC/SBC corner cases, {2*len(expected)} exact register/CPSR words')
PY
