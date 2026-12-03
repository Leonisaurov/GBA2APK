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
from collections import Counter
from pathlib import Path
expected=[x.split() for x in Path('expected.txt').read_text().splitlines()]
ref=[int(x,16) for x in Path('ref.txt').read_text().split()]
jvm=[int(x,16) for x in Path('jvm.txt').read_text().split()]
assert 5*len(expected)==len(ref)==len(jvm)
diag=Counter()
for i,(label,mask,*items) in enumerate(expected):
    mask=int(mask,16); values=[int(x,16) for x in items]
    r=ref[5*i:5*i+5];j=jvm[5*i:5*i+5]
    if mask!=0xffffffff:diag[(r[2]>>28&3,j[2]>>28&3)]+=1
    ra=r.copy();ja=j.copy()
    ra[2]&=mask;ja[2]&=mask
    assert ra==ja==values,(label,values,r,j)
print(f'PASS: {len(expected)} long multiplies, {5*len(expected)} exact defined result/register/CPSR words')
print('Observations only, architecturally unspecified C/V pairs (mGBA, Java):',sorted(diag.items()))
PY
