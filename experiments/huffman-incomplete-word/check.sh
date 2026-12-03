#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 1 ]] || { echo "Usage: $0 trusted-mgba-libretro.so" >&2; exit 2; }
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd "$here/../.." && pwd)
ref=$(realpath -e "$1")
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
"${arm}as" "$here/short.s" -o "$d/test.o"
"${arm}ld" -Ttext 0x08000000 "$d/test.o" -o "$d/test.elf"
"${arm}objcopy" -O binary "$d/test.elf" "$d/test.gba"
symbol(){ "${arm}nm" "$d/test.elf" | awk -v label="$1" '$3==label {print $1}'; }
call=$(symbol call_swi); packed=$(symbol packed)
read -r a b c r0 r1 done rest < <(timeout 8s python3 "$root/java/tests/holdout/snapshot_mgba.py" "$ref" "$d/test.gba")
src=$(printf '%08x' "$((16#$packed+12))")
[[ "$a $b $c $r0 $r1 $done" == "13579bdf 63156315 13579bdf $src 02005004 7c592ab1" ]]
node - "$root" "$d/test.gba" "$call" "$packed" <<'NODE'
const assert=require("node:assert/strict"),fs=require("node:fs");
const [root,file,call,packed]=process.argv.slice(2);
const api=require(root+"/tools/bios-visual-lowering");
const b=fs.readFileSync(file),offset=s=>parseInt(s,16)-0x08000000;
assert.equal(api.inspect(b,offset(call),false),null);
b.writeUInt32LE(0x428,offset(packed)); // Same tree/bitstream; only length differs.
const control=api.inspect(b,offset(call),false);
assert.deepEqual(control.data,[0x15,0x63,0x15,0x63]);
assert.equal(control.destEnd,0x02005004);
NODE
timeout 10s node "$root/tools/recompiler.js" "$d/test.gba" 120 --java-dir "$d/node" \
    --profile "$root/tools/profile-empty.json" --no-cartridge --bios-visual
test ! -e "$d/node/NativeBiosVisual.java"
echo 'PASS one mGBA Huffman remainder: whole fourth decoded byte written, stock lowering declines only the header length'
