#!/usr/bin/env bash
set -Eeuo pipefail
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd "$here/../.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$here/fixture.js" "$d/program.gba"
node --max-old-space-size=256 "$root/tools/recompiler.js" "$d/program.gba" 100 --java-dir "$d/gen" \
    --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt
rm "$d/program.gba"
"${j}java" -Xmx256m -XX:ActiveProcessorCount=1 -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 \
    -d "$d/classes" "$d/gen/"*.java "$root"/java/src/com/gba2apk/game/*.java \
    "$here/Probe.java"
"${j}java" -Xmx128m -XX:ActiveProcessorCount=1 -cp "$d/classes" com.gba2apk.game.Probe
