#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 1 ]] || { echo "Usage: $0 trusted-mgba-libretro.so" >&2; exit 2; }
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd "$here/../.." && pwd)
ref=$(realpath -e "$1")
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
for ((n=0;n<14;n++));do
    "${arm}as" --defsym "variant=$n" "$here/copy.s" -o "$d/case.o"
    "${arm}ld" -Ttext 0x08000000 "$d/case.o" -o "$d/case.elf"
    "${arm}objcopy" -O binary "$d/case.elf" "$d/case.gba"
    timeout 10s python3 "$root/java/tests/holdout/snapshot_mgba.py" "$ref" "$d/case.gba" >"$d/ref$n"
    timeout 10s node "$root/tools/recompiler.js" "$d/case.gba" 120 --java-dir "$d/gen$n" \
        --profile "$root/tools/profile-empty.json" --no-cartridge
    rm "$d/case.gba"
    "${j}javac" --release 8 -d "$d/classes$n" "$d/gen$n/"*.java "$root/java/src/com/gba2apk/game/"*.java "$here/CopyWitness.java"
    GBA2APK_REQUIRE_DETACHED=1 timeout 12s "${j}java" -cp "$d/classes$n" com.gba2apk.game.CopyWitness >"$d/java$n"
done
python3 - "$d" <<'PY'
from pathlib import Path
import sys
p=Path(sys.argv[1])
ref,java=([tuple(int(v,16) for v in (p/f"{lane}{n}").read_text().split()) for n in range(14)] for lane in ('ref','java'))
memory=lambda row:row[:6]+row[9:]
regs=lambda row:row[6:9]
assert all(len(x)==10 and x[5]==0x7c592ab1 for x in ref+java)
assert memory(ref[3])==memory(ref[4])==memory(ref[5])
assert all(ref[n][0]==0xcafebabe for n in range(9))
assert ref[2][1:5]==(0xcafebabe,)*4 and ref[3][4]==0xcafebabe and ref[6][4]==0x13429b14
assert [n for n in range(14) if memory(ref[n])!=memory(java[n])]==[9,10,13]
assert [n for n in range(14) if regs(ref[n])!=regs(java[n])]==[1,3,4,5,6,7,8,9,10,11,12]
assert (ref[9][2],ref[9][3],ref[10][4])==(0x13429ac7,0x13429b09,0x13429b09)
assert java[9][2]==java[9][3]==java[10][4]==0x13429abc
assert ref[13][1:3]==(0x0013009a,0xcafe009a)
print('PASS independent zero/count/canary and scalar overlap controls')
print('KNOWN gaps: positive overlap FastSet memory, odd CpuSet halfword reads, and register writeback')
PY
