#!/usr/bin/env bash
set -Eeuo pipefail
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd "$here/../.." && pwd)
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d/program.gba" <<'NODE'
const fs=require("node:fs"),b=Buffer.alloc(0x128);
b.writeUInt32LE(0xea00002e,0);b[0xb2]=0x96;b.writeUInt32LE(0xeafffffe,0xc0);
fs.writeFileSync(process.argv[2],b);
NODE
node --max-old-space-size=256 "$root/tools/recompiler.js" "$d/program.gba" 15 --java-dir "$d/gen" \
    --profile "$root/tools/profile-empty.json" --no-cartridge
rm "$d/program.gba"
"${j}java" -Xmx256m -XX:ActiveProcessorCount=1 -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -d "$d/classes" "$d/gen/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/Headless.java" "$here/Probe.java"
mkdir "$d/state"
"${j}java" -Xmx128m -XX:ActiveProcessorCount=1 -cp "$d/classes" com.gba2apk.game.Probe "$d/state"
