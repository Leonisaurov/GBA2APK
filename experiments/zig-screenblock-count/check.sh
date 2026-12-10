#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=${1:-$(cd "$here/../.." && pwd)}
d=$(mktemp -d); trap 'rm -rf -- "$d"' EXIT
j=${JAVA_HOME:+$JAVA_HOME/bin/}
mkdir "$d/java"; cp -R "$root/tools" "$d/"; cp -R "$root/java/src" "$d/java/"
cp "$here/"{size-count.js,fixture.js} "$d/tools/"
python3 "$here/size-stage.py" "$d"
node "$d/tools/fixture.js" "$d/input.gba"
timeout 20 node "$d/tools/recompiler.js" "$d/input.gba" 32 --profile "$root/tools/profile-empty.json" --no-cartridge --experimental-screenblock-count 0x08000162 --java-dir "$d/gen"
rm "$d/input.gba"
timeout 30 "${j}javac" --release 8 -d "$d/classes" "$d/gen/"*.java "$d/java/src/com/gba2apk/game/"*.java "$here/CountProbe.java"
timeout 10 "${j}java" -cp "$d/classes" com.gba2apk.game.CountProbe
