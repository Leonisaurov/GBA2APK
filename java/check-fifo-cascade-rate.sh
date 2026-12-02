#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d/test.gba" <<'JS'
const b=Buffer.alloc(0x204);b[0xb2]=0x96;
b.writeUInt32LE(0xea00007e,0);b.writeUInt32LE(0xeafffffe,0x200);
require("fs").writeFileSync(process.argv[2],b);
JS
node "$root/tools/recompiler.js" "$d/test.gba" 16 --java-dir "$d/generated" \
  --profile "$root/tools/profile-empty.json" --no-cartridge
rm "$d/test.gba"
"${j}javac" --release 8 -d "$d/classes" "$d/generated/"*.java \
    "$root/java/src/com/gba2apk/game/"*.java "$root/java/tests/holdout/FifoCascadeRateProbe.java"
"${j}java" -cp "$d/classes" com.gba2apk.game.FifoCascadeRateProbe
echo 'PASS FIFO A/B Timer1 cascade and standalone Timer1 report the actual sample cadence'
