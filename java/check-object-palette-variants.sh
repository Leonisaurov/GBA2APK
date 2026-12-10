#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d)
trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d/input.gba" <<'JS'
const b=Buffer.alloc(0x100);
b.writeUInt32LE(0xea00002e);b.writeUInt32LE(0xeafffffe,0xc0);b[0xb2]=0x96;
require("node:fs").writeFileSync(process.argv[2],b);
JS
node "$root/tools/recompiler.js" "$d/input.gba" 10 --java-dir "$d/g" --profile "$root/tools/profile-empty.json" --no-cartridge
"${j}javac" --release 8 -d "$d/classes" "$d/g/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ObjectPaletteVariantsProbe.java"
rm "$d/input.gba"
"${j}java" -Xmx256m -cp "$d/classes" com.gba2apk.game.ObjectPaletteVariantsProbe
