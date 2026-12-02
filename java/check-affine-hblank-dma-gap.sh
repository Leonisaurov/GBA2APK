#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d/program.gba" <<'NODE'
const fs=require("node:fs"),b=Buffer.alloc(0x128);
b.writeUInt32LE(0xea00002e,0);b[0xb2]=0x96;b.writeUInt32LE(0xeafffffe,0xc0);
fs.writeFileSync(process.argv[2],b);
NODE
node "$root/tools/recompiler.js" "$d/program.gba" 15 --java-dir "$d/gen" \
    --profile "$root/tools/profile-empty.json" --no-cartridge
if command -v "${j}javac" >/dev/null 2>&1; then
    compiler=("${j}javac" --release 8)
else
    compiler=("${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8)
fi
"${compiler[@]}" -d "$d/classes" "$d/gen/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/AffineHBlankDmaGapProbe.java"
rm "$d/program.gba"
"${j}java" -cp "$d/classes" com.gba2apk.game.AffineHBlankDmaGapProbe
