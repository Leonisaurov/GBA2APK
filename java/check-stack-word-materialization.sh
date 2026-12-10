#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$work" <<'JS'
const b=Buffer.alloc(512);
b.writeUInt32LE(0xea00002e);b[0xb2]=0x96;b.writeUInt32LE(0xeafffffe,0xc0);
require("node:fs").writeFileSync(process.argv[2]+"/stack-fixture.gba",b);
JS
node "$root/tools/recompiler.js" "$work/stack-fixture.gba" 16 --java-dir "$work/generated" --profile "$root/tools/profile-empty.json" --no-cartridge
rm "$work/stack-fixture.gba"
"${j}javac" --release 8 -d "$work/classes" "$work/generated/"*.java "$root/java/src/com/gba2apk/game/"*.java "$root/java/tests/StackWordMaterializationProbe.java"
"${j}java" -cp "$work/classes" com.gba2apk.game.StackWordMaterializationProbe
