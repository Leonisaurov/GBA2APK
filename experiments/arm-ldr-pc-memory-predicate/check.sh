#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 1 ]] || { echo "Usage: $0 TRUSTED_MGBA_0.10.5_LIBRETRO" >&2; exit 2; }
self=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(realpath "${GBA2APK_ROOT:-$self/../..}")
core=$(realpath "$1")
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}; clang=${CLANG:-clang}; j="${JAVA_HOME:+$JAVA_HOME/bin/}"
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT; cd "$d"
if command -v "${j}javac" >/dev/null; then compiler=("${j}javac" --release 8)
else compiler=("${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8); fi
for row in false_ram true_unproved true_retained false_io; do
 taken=0; retained=0; io=0; addr=0x02002400
 case "$row" in true_unproved) taken=1;; true_retained) taken=1; retained=1;; false_io) io=1; addr=0x04000200;; esac
 timeout 12s "$clang" --target=arm-none-eabi -mcpu=arm7tdmi -x assembler-with-cpp -c "$self/guest.s" -DTEST_TAKEN="$taken" -DTEST_RETAINED="$retained" -DTEST_IO="$io" -o "$row.o"
 "${arm}ld" -Ttext 0x08000000 "$row.o" -o "$row.elf"
 "${arm}objcopy" -O binary "$row.elf" "$row.gba"
 "${arm}nm" "$row.elf" > "$row.symbols"
 timeout 15s python3 "$self/ref.py" "$core" "$row.gba" > "$row.ref"
 timeout 25s node "$root/tools/recompiler.js" "$row.gba" 80 --java-dir "$row-gen" --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$row.json"
 rm "$row.gba"
 timeout 30s "${compiler[@]}" -d "$row-cls" "$row-gen"/*.java "$root/java/src/com/gba2apk/game/"*.java "$self/Probe.java"
 GBA2APK_REQUIRE_DETACHED=1 timeout 15s "${j}java" -cp "$row-cls" com.gba2apk.game.Probe "$addr" > "$row.jvm"
done
python3 - <<'PY'
import json,re
from pathlib import Path
for name,marker,addr,cpsr,reads in (
 ("false_ram",0x124a8bdf,0x02002400,0x800000df,0),
 ("false_io",0x124a8bdf,0x04000200,0x800000df,0),
 ("true_retained",0xd32607ac,0x02002404,0x600000df,1),
 ("true_unproved",0xd32607ac,0x02002404,0x600000df,1),
):
    symbols={k:int(a,16) for a,_,k in (row.split() for row in Path(name+".symbols").read_text().splitlines())}
    report=json.loads(Path(name+".json").read_text())
    p=report['coverage']['indirectTransfers']['predicatedArm']
    assert p['emittedSites']==p['entryGraphSites']==1
    assert p['examples']==[dict(site=symbols['load_site'],condition=0,kind="dynamic",family="ldr-pc-memory",entryReachable=True)]
    assert report['findings']['unresolvedIndirect']==0 # terminal metric only, not proof!
    keys={int(m,16) for f in Path(name+"-gen").glob("JavaBlock*.java") for m in re.findall(r"^case (0x[0-9a-f]+):",f.read_text(),re.M)}
    assert (symbols['success'] in keys)==(name=="true_retained"),(name,keys)
    r=tuple(int(s,16) for s in Path(name+".ref").read_text().split())
    assert r==(marker,addr,cpsr),(name,r)
    j=Path(name+".jvm").read_text().split()
    if name!="true_unproved":
        assert j==["complete",f"{marker:08x}", f"{addr:08x}", f"{cpsr:08x}",str(reads)], (name,j)
    else:
        assert j[:4]==["stop",f"{addr:08x}", f"{cpsr:08x}",str(reads)], (name,j)
        assert " ".join(j[4:]).startswith(f"bloque sin traducir PC={symbols['success']:x} modo=ARM"),j
    print("PASS",name,"reads",reads)
print('PASS: false predicate never reads; true memory edge remains unproved even when the destination is emitted')
PY
