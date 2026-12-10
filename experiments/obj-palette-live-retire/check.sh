#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=${1:-$(cd "$here/../.." && pwd)}
d=$(mktemp -d); trap 'rm -rf -- "$d"' EXIT
mkdir -p "$d/java"
cp -R "$root/tools" "$d/"
cp -R "$root/java/src" "$d/java/"
cp "$here/fixture.js" "$d/tools/obj-fixture.js"
cp "$here/obj-live-hook.js" "$d/tools/"
python3 "$here/stage.py" "$d"
node "$here/fixture.js" "$d/input.gba"
# Separate original test roots for foreign entry and the IRQ vector.
printf '{"seeds":[134218081,134218144],"relocations":[]}' > "$d/profile.json"
timeout 20 node "$d/tools/recompiler.js" "$d/input.gba" 32 --profile "$d/profile.json" --no-cartridge --experimental-live-obj --java-dir "$d/gen"
rm "$d/input.gba"
j=${JAVA_HOME:+$JAVA_HOME/bin/}
timeout 30 "${j}javac" --release 8 -d "$d/classes" "$d/gen/"*.java "$d/java/src/com/gba2apk/game/"*.java "$here/Probe.java"
timeout 10 "${j}java" -cp "$d/classes" com.gba2apk.game.Probe
