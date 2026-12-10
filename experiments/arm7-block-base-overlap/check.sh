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
python3 - <<'PY'
from pathlib import Path
base=0x02002010
architectural=[]
known_mgba=[]
for p,u in ((0,1),(1,1),(0,0),(1,0)):
    writeback=base+(8 if u else -8)
    low=(base+4*p if u else base-8+4*(not p))
    at=(low-(base-16))//4
    for case,(w,l,regs) in enumerate(((1,0,(2,4)),(1,0,(1,2)),(0,0,(1,2)),(1,0,(1,4)),
                                       (1,1,(2,4)),(1,1,(1,2)),(0,1,(1,2)),(1,1,(1,4)),(1,0,(1,2)))):
        gpr={1:0xad71b364,2:base,4:0x35a65bf2}
        fetched=[0x10214283+17*i for i in range(8)]
        if case!=8: # EQ false because the fixture sets NZCV=1010.
            for i,r in enumerate(regs):
                if l: gpr[r]=fetched[at+i]
                else: fetched[at+i]=writeback if r==2 and w and i>0 else gpr[r]
            if w and not(l and 2 in regs): gpr[2]=writeback
        row=[gpr[2],gpr[1],gpr[4],0xa00000df,*fetched]
        architectural.extend(row)
        # mGBA 0.10.5 stores the old Rn here, contrary to the ARM7TDMI-S
        # base-in-list rule. Record only this exact reference gap.
        mgba=row.copy()
        if case==1: mgba[4+at+1]=base
        known_mgba.extend(mgba)
def words(path):return [int(s,16) for s in Path(path).read_text().split()]
actual,reference=words('jvm.txt'),words('ref.txt')
assert len(actual)==len(reference)==432
for i,(x,y,z,w) in enumerate(zip(actual,reference,architectural,known_mgba)):
    assert (x,y)==(z,w),(i,hex(x),hex(y),hex(z),hex(w))
assert sum(a!=b for a,b in zip(actual,reference))==4
print('PASS: 432 architectural result words; 428 mGBA matches and four exact pinned STM reference differences')
PY
