#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 2 || $# == 3 ]] || { echo "Usage: $0 local-pinned-babel.js local-pinned-rhino.jar [trusted-mgba-libretro.so]" >&2; exit 2; }
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd -- "$here/../.." && pwd)
babel=$(realpath -e "$1"); rhino=$(realpath -e "$2")
printf '%s  %s\n' \
  7acf405141ca9e611b6d40aeef52071432d5f387cf906fc3556fb9f0b1a28601 "$babel" \
  e7ff37ec00b4c19ea16f42b5b3a601616d559dbb76e65bc9d094bd6bda2a925d "$rhino" | sha256sum -c -
ref=${3:-}
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
mkdir "$d"/{stage,classes}
node "$root/tools/tests/heap-lz77-assets.js" "$d"
node - "$d" <<'NODE'
const fs=require("node:fs"),d=process.argv[2],b=fs.readFileSync(d+"/heap-lz-2.gba");
const broken=Buffer.from(b);broken[0x704]=0x80;fs.writeFileSync(d+"/heap-lz-4.gba",broken);
const unowned=Buffer.from(b);unowned.writeUInt16LE(0x2200,0x222);fs.writeFileSync(d+"/heap-lz-5.gba",unowned);
function single(n,input,at){
    const small=fs.readFileSync(d+"/heap-lz-"+input+".gba");
    small.writeUInt32LE(0x110,at);small.set([0,0xad,0xde,0xad,0xbe,0xef],at+4);
    fs.writeFileSync(d+"/heap-lz-"+n+".gba",small);
    return small;
}
const small=single(6,2,0x700);
single(7,3,0x800);
const malformed=Buffer.from(small);malformed[0x704]=0x80;fs.writeFileSync(d+"/heap-lz-8.gba",malformed);
NODE
if [[ "$ref" ]]; then
    arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
    "${arm}as" "$here/one-byte-wram-oracle.s" -o "$d/oracle.o"
    "${arm}ld" -Ttext 0x08000000 "$d/oracle.o" -o "$d/oracle.elf"
    "${arm}objcopy" -O binary "$d/oracle.elf" "$d/oracle.gba"
    data=$(timeout 15s python3 "$root/java/tests/holdout/snapshot_mgba.py" "$ref" "$d/oracle.gba")
    [[ "$data" == '0000005e 000000ad 0000005f 00000000 00000000 7c592ab1 00000000 00000000 00000000 00000000' ]]
    echo 'PASS mGBA HLE ARM byte-output SWI exactly writes one byte'
fi
node - "$root/tools/bios-visual-lowering.js" "$d" <<'NODE'
const fs=require("node:fs"),assert=require("node:assert/strict"),a=require(process.argv[2]),d=process.argv[3];
const b=fs.readFileSync(d+"/heap-lz-6.gba"),p=0x08000700;
assert.equal(a.decodeLz77(b,p),null); // sprite/palette decoder keeps existing size floor
assert.deepEqual(a.decodeHeapWramLz77(b,p),{data:[173],end:0x706,size:1});
assert.equal(a.decodeHeapWramLz77(b.subarray(0,0x705),p),null); // missing literal
assert.equal(a.decodeHeapWramLz77(fs.readFileSync(d+"/heap-lz-8.gba"),p),null);
b[0x700]=0x30;assert.equal(a.decodeHeapWramLz77(b,p),null); // not RLE
NODE
bash "$root/factory/stage-compiler.sh" "$d/stage"
node "$root/factory/lower-bundle-syntax.js" "$d/stage" "$babel"
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
"${j}javac" --release 8 -cp "$rhino" -d "$d/classes" "$here/RhinoLz77Compiler.java"
for n in 2 3 4 5 6 7 8;do
    mkdir "$d/rhino$n"
    timeout 20s "${j}java" -Xmx128m -cp "$d/classes:$rhino" RhinoLz77Compiler "$d/stage" "$d/heap-lz-$n.gba" "$d/rhino$n"
    timeout 10s node "$root/tools/recompiler.js" "$d/heap-lz-$n.gba" 180 --java-dir "$d/node$n" \
        --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt --record-cursors --mono-glyphs \
        --local-arm-dispatch --bios-visual --irq-bootstrap
    diff -qr "$d/node$n" "$d/rhino$n"
done
timeout 10s node "$root/tools/recompiler.js" "$d/heap-lz-6.gba" 180 --java-dir "$d/attached6" \
    --profile "$root/tools/profile-empty.json"
"${j}javac" --release 8 -d "$d/attached-classes6" "$d/attached6/"*.java "$root/java/src/com/gba2apk/game/"*.java "$here/OneByteLz77Probe.java"
timeout 15s "${j}java" -cp "$d/attached-classes6" com.gba2apk.game.OneByteLz77Probe 0x03006100 0x08000700 "$d/heap-lz-6.gba"
rm "$d"/*.gba
for n in 6 7;do
    test -s "$d/rhino$n/NativeHeapLz77Assets.java"
    if grep -Fiq 'deadbeef' "$d/rhino$n/NativeHeapLz77Assets.java"; then echo 'encoded padding leaked' >&2; exit 1; fi
    "${j}javac" --release 8 -d "$d/app$n" "$d/rhino$n/"*.java "$root/java/src/com/gba2apk/game/"*.java "$here/OneByteLz77Probe.java"
    cell=0x03006100; source=0x08000700
    if ((n==7));then cell=0x03006500;source=0x08000800;fi
    GBA2APK_REQUIRE_DETACHED=1 timeout 15s "${j}java" -cp "$d/app$n" com.gba2apk.game.OneByteLz77Probe "$cell" "$source"
done
for n in 2 3;do
    test -s "$d/rhino$n/NativeHeapLz77Assets.java"
    read -r -a args <"$d/heap-lz-$n.expect"
    "${j}javac" --release 8 -d "$d/app$n" "$d/rhino$n/"*.java "$root/java/src/com/gba2apk/game/"*.java "$root/java/tests/HeapLz77AssetsProbe.java"
    GBA2APK_REQUIRE_DETACHED=1 timeout 15s "${j}java" -cp "$d/app$n" com.gba2apk.game.HeapLz77AssetsProbe "${args[@]}"
done
# Other synthetic LZ assets may remain in the same catalog. The original
# source must not be admitted when malformed or disconnected from its caller.
for n in 4 5 8;do
    if [[ -e "$d/rhino$n/NativeHeapLz77Assets.java" ]] && grep -Fq '0x8000700' "$d/rhino$n/NativeHeapLz77Assets.java"; then
        echo 'Malformed/unowned LZ77 source admitted' >&2; exit 1
    fi
done
echo 'PASS actual full compiler parity for typed overlapping LZ77 and rejected sources'
