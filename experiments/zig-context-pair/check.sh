#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
p=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
: "${ZIG:?Zig 0.14.1 executable}"
: "${MGBA_LIBRETRO:?mGBA libretro core}"
w=$(mktemp -d);trap 'rm -rf "$w"' EXIT
export ZIG_GLOBAL_CACHE_DIR="$w/zig-global" ZIG_LOCAL_CACHE_DIR="$w/zig-local"
"${p}as" "$here/boot.s" -o "$w/boot.o"
for id in 0 1 2 3;do
    dir="$w/$id";mkdir "$dir"
    cp "$here/pair.zig" "$dir/pair.zig"
    printf 'pub const value = %s;\n' "$id" > "$dir/mode.zig"
    "$ZIG" build-obj "$dir/pair.zig" -target arm-freestanding-eabi -mcpu=arm7tdmi -OReleaseSmall -femit-bin="$dir/pair.o"
    "${p}ld" -T "$here/layout.ld" "$w/boot.o" "$dir/pair.o" -o "$dir/guest.elf"
    "${p}objcopy" -O binary "$dir/guest.elf" "$dir/guest.gba"
    "${p}readelf" -SW "$dir/guest.elf" > "$dir/sections"
    node "$here/prove.js" "$dir/guest.gba" "$dir/sections" > "$dir/evidence.json"
    node - "$dir/evidence.json" "$id" <<'JS'
const a=require("node:assert/strict"),[f,id]=process.argv.slice(2),v=require(f);
a.equal(v.evidence.length,2);
const [A,B]=v.evidence;
a.equal(A.contextStatus,"bounded-context-shape");
a.equal(A.callbackStatus,"scoped-leaf-r0-context-r1-word");
a.deepEqual(A.scopedRead,{relativeCell:0,offset:0,width:4});
a.equal(B.contextStatus,id==="1"?"context-interior-or-outside":"bounded-context-shape");
a.equal(B.callbackStatus,id==="2"?"context-register-escapes":id==="3"?"callback-abi-unproved":"scoped-leaf-r0-context-r1-word");
a.deepEqual(B.scopedRead,id==="0"?{relativeCell:8,offset:4,width:4}:null);
console.log("PASS mode "+id+": separate slot B context and callback evidence "+JSON.stringify(B));
JS
    if [[ "$id" == 0 ]];then
        python3 "$here/oracle.py" "$MGBA_LIBRETRO" "$dir/guest.gba"
        node - "$dir" <<'JS'
const fs=require("node:fs"),d=process.argv[2],v=require(d+"/evidence.json"),base=0x08000000;
const original=fs.readFileSync(d+"/guest.gba");
const changed=Buffer.from(original);
changed.fill(0x53,v.contextBounds[0]-base,v.contextBounds[1]-base);
fs.writeFileSync(d+"/different-context-data.gba",changed);
const interior=Buffer.from(original),slot=v.table-base+12;
interior.writeUInt32LE(interior.readUInt32LE(slot)+4,slot);
fs.writeFileSync(d+"/callback-interior.gba",interior);
JS
        node "$here/prove.js" "$dir/different-context-data.gba" "$dir/sections" > "$dir/different-context-data.json"
        cmp "$dir/evidence.json" "$dir/different-context-data.json"
        node "$here/prove.js" "$dir/callback-interior.gba" "$dir/sections" > "$dir/interior.json"
        node -e 'const a=require("node:assert/strict"),x=require(process.argv[1]).evidence[1];
            a.equal(x.contextStatus,"bounded-context-shape");a.equal(x.callbackStatus,"callback-interior");a.equal(x.scopedRead,null)' "$dir/interior.json"
        echo "PASS proof survives changed context values and refuses otherwise linked interior callback pointer"
    fi
done
