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
node "$here/fixture.js" "$w"
bash "$root/factory/stage-compiler.sh" "$w/stage"
cp "$here/probe.js" "$w/stage/probe.js"
for n in 0 1;do
    mkdir "$w/node/$n" "$w/rhino/$n"
    node "$w/stage/probe.js" "$w/bg-$n.gba" "$w/node/$n"
done
node "$root/factory/lower-bundle-syntax.js" "$w/stage" "$babel"
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
"${j}javac" --release 8 -cp "$rhino" -d "$w/classes" "$here/RhinoTilemapProbe.java"
for n in 0 1;do
    timeout 25s "${j}java" -Xmx128m -cp "$w/classes:$rhino" RhinoTilemapProbe "$w/stage" "$w/stage/probe.js" "$w/bg-$n.gba" "$w/rhino/$n"
    diff -qr "$w/node/$n" "$w/rhino/$n"
done
test ! -e "$w/rhino/1/NativeBgLayerLayout.java"
rm "$w"/bg-*.gba
"${j}javac" --release 8 -d "$w/classes" "$w/rhino/0/NativeBgLayerLayout.java" "$here/TypedTilemapProbe.java"
timeout 15s "${j}java" -cp "$w/classes" com.gba2apk.game.TypedTilemapProbe
echo 'PASS actual staged Rhino and Node agree on exact text BG map and geometry ownership rejection'
