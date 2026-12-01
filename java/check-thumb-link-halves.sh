#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d/split.gba" <<'JS'
const b=Buffer.alloc(1024);
const w=(p,v)=>b.writeUInt32LE(v,p),h=(p,v)=>b.writeUInt16LE(v,p);
w(0,0xea00007e);b[0xb2]=0x96;
w(0x200,0xe59f0000); w(0x204,0xe12fff10); w(0x208,0x08000221);
[0xf001,0x4674,0xf7ff,0x4675,0x2fab,0xd009,0xf000,0xe000,0x46c0,
    0xf808,0x275a,0xe7fe].forEach((v,i)=>h(0x220+2*i,v));
h(0x240,0x4676); h(0x242,0x4770);
require("node:fs").writeFileSync(process.argv[2],b);
JS
node "$root/tools/recompiler.js" "$d/split.gba" 100 --java-dir "$d/gen" --profile "$root/tools/profile-empty.json" --no-cartridge
"${j}javac" --release 8 -d "$d/classes" "$d/gen/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ThumbLinkHalvesProbe.java"
rm "$d/split.gba"
"${j}java" -cp "$d/classes" com.gba2apk.game.ThumbLinkHalvesProbe
