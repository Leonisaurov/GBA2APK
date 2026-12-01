#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d/stub.gba" <<'NODE'
const fs=require("node:fs"),b=Buffer.alloc(0x128);
b.writeUInt32LE(0xea00002e,0);b[0xb2]=0x96;
b.writeUInt32LE(0xeafffffe,0xc0); // only supplies Program constants to the detached JVM
fs.writeFileSync(process.argv[2],b);
NODE
node "$root/tools/recompiler.js" "$d/stub.gba" 8 --java-dir "$d/gen" \
    --profile "$root/tools/profile-empty.json" --no-cartridge
"${j}javac" --release 8 -d "$d/classes" "$d/gen/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/VisibleAffineBoundaryProbe.java" \
    "$root/java/tests/AffineLineLatchProbe.java"
rm "$d/stub.gba"
"${j}java" -cp "$d/classes" com.gba2apk.game.VisibleAffineBoundaryProbe "$@"
