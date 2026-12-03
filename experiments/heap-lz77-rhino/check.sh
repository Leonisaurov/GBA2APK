#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 2 ]] || { echo "Usage: $0 local-pinned-babel.js local-pinned-rhino.jar" >&2; exit 2; }
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd -- "$here/../.." && pwd)
babel=$(realpath -e "$1"); rhino=$(realpath -e "$2")
printf '%s  %s\n' \
  7acf405141ca9e611b6d40aeef52071432d5f387cf906fc3556fb9f0b1a28601 "$babel" \
  e7ff37ec00b4c19ea16f42b5b3a601616d559dbb76e65bc9d094bd6bda2a925d "$rhino" | sha256sum -c -
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
mkdir "$d"/{stage,classes}
node "$root/tools/tests/heap-lz77-assets.js" "$d"
node - "$d" <<'NODE'
const fs=require("node:fs"),d=process.argv[2],b=fs.readFileSync(d+"/heap-lz-2.gba");
const broken=Buffer.from(b);broken[0x704]=0x80;fs.writeFileSync(d+"/heap-lz-4.gba",broken);
const unowned=Buffer.from(b);unowned.writeUInt16LE(0x2200,0x222);fs.writeFileSync(d+"/heap-lz-5.gba",unowned);
const small=Buffer.from(b);small.writeUInt32LE(0x110,0x700);small[0x704]=0;small[0x705]=0xad;fs.writeFileSync(d+"/heap-lz-6.gba",small);
NODE
bash "$root/factory/stage-compiler.sh" "$d/stage"
node "$root/factory/lower-bundle-syntax.js" "$d/stage" "$babel"
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
"${j}javac" --release 8 -cp "$rhino" -d "$d/classes" "$here/RhinoLz77Compiler.java"
for n in 2 3 4 5 6;do
    mkdir "$d/rhino$n"
    timeout 20s "${j}java" -Xmx128m -cp "$d/classes:$rhino" RhinoLz77Compiler "$d/stage" "$d/heap-lz-$n.gba" "$d/rhino$n"
    timeout 10s node "$root/tools/recompiler.js" "$d/heap-lz-$n.gba" 180 --java-dir "$d/node$n" \
        --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt --record-cursors --mono-glyphs \
        --local-arm-dispatch --bios-visual --irq-bootstrap
    diff -qr "$d/node$n" "$d/rhino$n"
done
timeout 10s node "$root/tools/recompiler.js" "$d/heap-lz-6.gba" 180 --java-dir "$d/attached6" \
    --profile "$root/tools/profile-empty.json"
"${j}javac" --release 8 -d "$d/attached-classes6" "$d/attached6/"*.java "$root/java/src/com/gba2apk/game/"*.java "$here/OneByteLzGapProbe.java"
timeout 15s "${j}java" -cp "$d/attached-classes6" com.gba2apk.game.OneByteLzGapProbe "$d/heap-lz-6.gba"
rm "$d"/*.gba
"${j}javac" --release 8 -d "$d/app6" "$d/rhino6/"*.java "$root/java/src/com/gba2apk/game/"*.java "$here/OneByteLzGapProbe.java"
GBA2APK_REQUIRE_DETACHED=1 timeout 15s "${j}java" -cp "$d/app6" com.gba2apk.game.OneByteLzGapProbe
for n in 2 3;do
    test -s "$d/rhino$n/NativeHeapLz77Assets.java"
    read -r -a args <"$d/heap-lz-$n.expect"
    "${j}javac" --release 8 -d "$d/app$n" "$d/rhino$n/"*.java "$root/java/src/com/gba2apk/game/"*.java "$root/java/tests/HeapLz77AssetsProbe.java"
    GBA2APK_REQUIRE_DETACHED=1 timeout 15s "${j}java" -cp "$d/app$n" com.gba2apk.game.HeapLz77AssetsProbe "${args[@]}"
done
# Other synthetic LZ assets may remain in the same catalog. The original
# source must not be admitted when malformed or disconnected from its caller.
for n in 4 5;do
    if [[ -e "$d/rhino$n/NativeHeapLz77Assets.java" ]] && grep -Fq '0x8000700' "$d/rhino$n/NativeHeapLz77Assets.java"; then
        echo 'Malformed/unowned LZ77 source admitted' >&2; exit 1
    fi
done
echo 'PASS actual full compiler parity for typed overlapping LZ77 and rejected sources'
