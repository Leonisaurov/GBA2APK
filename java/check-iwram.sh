#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
tmp=$(mktemp -d);trap 'rm -rf "$tmp"' EXIT
node - "$tmp" <<'JS'
const fs=require("fs"),folder=process.argv[2], rom=Buffer.alloc(1024);
for(const [off,op] of [[0,0xea00007e],[0x200,0xeafffffe],[0x248,0xe1a0100f],[0x24c,0xe3a00007],[0x250,0xe12fff1e]])rom.writeUInt32LE(op,off);
fs.writeFileSync(folder+"/test.gba",rom);
fs.writeFileSync(folder+"/profile.json",JSON.stringify({seeds:[],relocations:[{rom:"0x08000248",iwram:"0x03003580",len:"0x0c",thumb:false},{rom:"0x08000248",iwram:"0x030035c0",len:"0x0c",thumb:false}]}));
JS
node "$root/tools/recompiler.js" "$tmp/test.gba" 100 --profile "$tmp/profile.json" --java-dir "$tmp/gen"
"${j}javac" --release 8 -d "$tmp/classes" "$tmp"/gen/*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/IwramRegression.java"
"${j}java" -cp "$tmp/classes" com.gba2apk.game.IwramRegression "$tmp/test.gba"
