#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 2 ]] || { echo "Usage: $0 local-pinned-babel.js local-pinned-rhino.jar" >&2; exit 2; }
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd "$here/../.." && pwd)
babel=$(realpath -e "$1"); rhino=$(realpath -e "$2")
printf '%s  %s\n' \
  7acf405141ca9e611b6d40aeef52071432d5f387cf906fc3556fb9f0b1a28601 "$babel" \
  e7ff37ec00b4c19ea16f42b5b3a601616d559dbb76e65bc9d094bd6bda2a925d "$rhino" | sha256sum -c -
w=$(mktemp -d);trap 'rm -rf "$w"' EXIT
mkdir "$w"/{stage,classes,node,rhino}
node - "$w/resource.gba" <<'NODE'
const fs=require("node:fs"),b=Buffer.alloc(0x900);
for(const [i,start] of [0x230,0x460,0x6a0].entries()){
    b[start]=2;b[start+3]=2;b.fill(255,start+76,start+276);b.set([0,1],start+76);
    b.writeUInt32LE(284,start+276);b.writeUInt32LE(300,start+280);
    b.set([1,i===2?1:0x81,255,61+i,2,3,4,5,0,1,254,9,6,7,8,0x80,0,0,0xba,0xba],start+284);
}
fs.writeFileSync(process.argv[2],b);
NODE
bash "$root/factory/stage-compiler.sh" "$w/stage"
cp "$here/probe.js" "$w/stage/probe.js"
node "$w/stage/probe.js" "$w/resource.gba" "$w/node"
node "$root/factory/lower-bundle-syntax.js" "$w/stage" "$babel"
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
"${j}javac" --release 8 -cp "$rhino" -d "$w/classes" "$here/RhinoAssetProbe.java"
timeout 25s "${j}java" -Xmx128m -cp "$w/classes:$rhino" RhinoAssetProbe "$w/stage" "$w/stage/probe.js" "$w/resource.gba" "$w/rhino"
diff -qr "$w/node" "$w/rhino"
rm "$w/resource.gba"
"${j}javac" --release 8 -d "$w/classes" "$w/rhino/NativeMaxmodEvents.java" "$here/TypedReadProbe.java"
timeout 15s "${j}java" -cp "$w/classes" com.gba2apk.game.TypedReadProbe
echo 'PASS exact Node/Rhino typed emission and diagnostics'
