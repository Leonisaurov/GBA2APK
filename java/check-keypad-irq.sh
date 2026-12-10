#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d/p.gba" <<'JS'
const fs=require("node:fs"),b=Buffer.alloc(0x180);
const words=(p,a)=>a.forEach((word,i)=>b.writeUInt32LE(word>>>0,p+4*i));
words(0,[0xea00002e]);b[0xb2]=0x96;
words(0xc0,[0xe59f0008,0xe59f1008,0xe5810000,0xeafffffe,0x08000140,0x03007ffc]);
words(0x140,[0xe59f0018,0xe3a01a01,0xe1c010b2,0xe59f0010,0xe5901000,0xe2811001,
    0xe5801000,0xe12fff1e,0x04000200,0x02000030]);
fs.writeFileSync(process.argv[2],b);
JS
node "$root/tools/recompiler.js" "$d/p.gba" 80 --java-dir "$d/g" --profile "$root/tools/profile-empty.json" --no-cartridge
"${j}javac" --release 8 -d "$d/c" "$d/g/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/KeypadIrqProbe.java"
rm "$d/p.gba"
"${j}java" -cp "$d/c" com.gba2apk.game.KeypadIrqProbe
