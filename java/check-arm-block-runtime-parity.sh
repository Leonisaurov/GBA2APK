#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf -- "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/crt-executable-banks.js" "$d"
node - "$d" <<'JS'
const fs=require("node:fs"),dir=process.argv[2],rom=fs.readFileSync(dir+"/crt-ram-0.gba");
const op=[0xe8a30009,0xe8b30009,0xe8a30000,0x08a30009,0x08b30009,0xe8c30009];
for(let i=0;i<op.length;i++){
    const source=0x800+4*i,ordinary=0x980+8*i;
    rom.writeUInt32LE(op[i]>>>0,source);
    rom.writeUInt32LE(op[i]>>>0,ordinary);rom.writeUInt32LE(0xeafffffe,ordinary+4);
}
rom.writeUInt32LE(0xe12fff1e,0x800+4*op.length);
fs.writeFileSync(dir+"/block.gba",rom);
const seeds=op.map((_,i)=>0x08000980+8*i);
fs.writeFileSync(dir+"/detached.json",JSON.stringify({seeds,relocations:[]}));
fs.writeFileSync(dir+"/relift.json",JSON.stringify({seeds,preciseRelocation:true,
    relocations:[{rom:"0x08000980",iwram:"0x03003800",len:"0x30",thumb:false}]}));
JS
node "$root/tools/recompiler.js" "$d/block.gba" 220 --java-dir "$d/bank" --profile "$d/detached.json" --no-cartridge --typed-crt
node "$root/tools/recompiler.js" "$d/block.gba" 220 --java-dir "$d/relift" --profile "$d/relift.json"
mv "$d/block.gba" "$d/attached-reference"
rm "$d"/*.gba
for mode in bank relift;do
    "${j}javac" --release 8 -d "$d/$mode-classes" "$d/$mode/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ArmBlockRuntimeParity.java"
    args=(); if [[ $mode == relift ]]; then args+=("$d/attached-reference"); fi
    "${j}java" -cp "$d/$mode-classes" com.gba2apk.game.ArmBlockRuntimeParity "$mode" "${args[@]}"
done
