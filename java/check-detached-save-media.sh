#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
for n in 0 1 2; do
    node - "$d/save.gba" "$n" <<'JS'
const b=Buffer.alloc(1024);
b.writeUInt32LE(0xea00007e,0);b[0xb2]=0x96;b.writeUInt32LE(0xeafffffe,0x200);
b.write(["SRAM_V","FLASH512_V","FLASH1M_V"][Number(process.argv[3])],0x300);
require("node:fs").writeFileSync(process.argv[2],b);
JS
    node "$root/tools/recompiler.js" "$d/save.gba" 100 --java-dir "$d/g$n" --profile "$root/tools/profile-empty.json" --no-cartridge
    "${j}javac" --release 8 -d "$d/c$n" "$d/g$n/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/DetachedSaveMediaProbe.java" \
        "$root/java/tests/Headless.java" "$root/java/state/com/gba2apk/game/InstantSlots.java"
    rm "$d/save.gba"
    for step in write read;do "${j}java" -cp "$d/c$n" com.gba2apk.game.DetachedSaveMediaProbe "$n" "$step" "$d/save$n.bin";done
done
