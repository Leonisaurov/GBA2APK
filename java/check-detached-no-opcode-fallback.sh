#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf -- "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d/probe.gba" <<'JS'
const rom=Buffer.alloc(0x400);
rom.writeUInt32LE(0xea00007e,0);rom[0xb2]=0x96;
rom.writeUInt32LE(0xe3a02007,0x200); // known Java case: MOV r2,#7
rom.writeUInt32LE(0xeafffffe,0x204);
require("node:fs").writeFileSync(process.argv[2],rom);
JS
node "$root/tools/recompiler.js" "$d/probe.gba" 64 --java-dir "$d/gen" --profile "$root/tools/profile-empty.json" --no-cartridge
rm "$d/probe.gba"
"${j}javac" --release 8 -d "$d/classes" "$d/gen/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/DetachedNoOpcodeFallback.java"
"${j}java" -cp "$d/classes" com.gba2apk.game.DetachedNoOpcodeFallback
