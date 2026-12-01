#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
for n in 6 14; do
    node - "$d/test.gba" "$n" <<'JS'
const b=Buffer.alloc(Number(process.argv[3])===6?1024:0x1001000);
b.writeUInt32LE(0xea00007e,0);b[0xb2]=0x96;b.writeUInt32LE(0xeafffffe,0x200);
b.write("EEPROM_V120",0x300);
require("node:fs").writeFileSync(process.argv[2],b);
JS
    node "$root/tools/recompiler.js" "$d/test.gba" 100 --java-dir "$d/gen$n" --profile "$root/tools/profile-empty.json" --no-cartridge
    "${j}javac" --release 8 -d "$d/c$n" "$d/gen$n/"*.java "$root"/java/src/com/gba2apk/game/*.java \
        "$root/java/tests/Headless.java" "$root/java/tests/DetachedEepromProbe.java"
    rm "$d/test.gba"
    for step in write read;do "${j}java" -cp "$d/c$n" com.gba2apk.game.DetachedEepromProbe "$n" "$step" "$d/save$n.bin";done
done
