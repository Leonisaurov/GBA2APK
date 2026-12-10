#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
src=$root/java/tests/holdout
flags=()
selected=false
if [[ ${1:-} == --typed ]]; then flags+=(--typed-crt-boolean-bytes); selected=true; shift; fi
ref=${1:-}
[[ $# -le 1 ]]
node "$root/tools/tests/crt-resource-audit.js" --partial-data "$d"
for n in 1 0 2 3; do
    "${arm}as" --defsym "variant=$n" "$src/crt-boolean-byte-irq.s" -o "$d/tail.o"
    "${arm}ld" -Ttext 0x08000000 "$d/tail.o" -o "$d/tail.elf"
    "${arm}objcopy" -O binary "$d/tail.elf" "$d/tail.bin"
    node - "$d/data-0.gba" "$d/tail.bin" "$d/input.gba" "$root/tools/crt-resource-audit.js" <<'JS'
const fs=require("node:fs"), b=fs.readFileSync(process.argv[2]), tail=fs.readFileSync(process.argv[3]);
tail.copy(b,0x1400,0x1400,0x1600);tail.copy(b,0x2400,0x2400);
b.writeUInt32LE((0xea000000|((0x1400-0x214-8)/4))>>>0,0x214);
b.writeUInt32LE(0x08002400,0x1e8);
b.writeUInt32LE(0x03001000,0x1ec);
b.writeUInt32LE(0x84000008,0x1f0);
b.writeUInt32LE(0xd5b18e72,0x2054);
const api=require(process.argv[5]);
const row=image=>api.closedPlans(image,true,true)[0].rows[0];
if(JSON.stringify(row(b).booleanBytes)!=="[[85,142]]" || api.closedPlans(b,true)[0].rows[0].booleanBytes)
    throw Error("Wrong lane (or default changed)");
for(const [off,op] of [[0x2402,0x881a],[0x2402,0x7812],[0x2404,0x2a01],[0x2404,0x2900],[0x2406,0xd200]]){
    const bad=Buffer.from(b);bad.writeUInt16LE(op,off);
    if(row(bad).booleanBytes?.length)throw Error("Unsafe initializer matched: "+op.toString(16));
}
const out=Buffer.alloc(0x41000);b.copy(out);fs.writeFileSync(process.argv[4],out);
JS
    node "$root/tools/recompiler.js" "$d/input.gba" 600 --java-dir "$d/g$n" \
        --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt "${flags[@]}"
    if [[ "$ref" ]]; then
        timeout 15s python3 "$src/snapshot_mgba.py" "$ref" "$d/input.gba" >"$d/ref$n"
        python3 - "$d/ref$n" "$n" <<'PYCODE'
from pathlib import Path
import sys
got=[int(t,16) for t in Path(sys.argv[1]).read_text().split()]
n=int(sys.argv[2])
assert got==[142,21,2,1,[114,0,177,213][n],0x7c592ab1,0x12,0,1,0],got
PYCODE
    fi
    rm "$d/input.gba"
    "${j}javac" --release 8 -d "$d/c$n" "$d/g$n/"*.java \
        "$root/java/src/com/gba2apk/game/"*.java "$src/CrtBooleanByteIrqProbe.java"
    expected=03000455
    if [[ "$selected" == true ]]; then
        expected=$(printf '%08x' $((n==1?0:0x03000454+n)))
    fi
    GBA2APK_REQUIRE_DETACHED=1 "${j}java" -cp "$d/c$n" com.gba2apk.game.CrtBooleanByteIrqProbe "$expected"
done
