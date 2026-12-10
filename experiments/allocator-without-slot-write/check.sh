#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
node=${NODE_CMD:-node}; java=${JAVA_CMD:-java}; javac=${JAVAC_CMD:-javac}
"$node" "$here/fixture.js" "$tmp/input.gba"
printf '%s\n' '{"seeds":[],"relocations":[]}' >"$tmp/profile.json"
"$node" "$repo/tools/recompiler.js" "$tmp/input.gba" 120 --profile "$tmp/profile.json" --no-cartridge --java-dir "$tmp/program"
rm "$tmp/input.gba"
"$javac" -source 8 -target 8 -d "$tmp/classes" "$tmp/program/"*.java "$repo/java/src/com/gba2apk/game/"*.java "$here/Probe.java"
"$java" -cp "$tmp/classes" com.gba2apk.game.Probe
