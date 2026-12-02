#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d" <<'JS'
const fs=require("node:fs"),d=process.argv[2],rom=Buffer.alloc(0x610);
const w=(at,v)=>rom.writeUInt32LE(v>>>0,at),base=0x08000000;
w(0,0xea00007e);rom[0xb2]=0x96;w(0x200,0xeafffffe);
w(0x600,0xd34f8701);
function put(site,...ops){ops.forEach((op,n)=>w(site+4*n,op));w(site+0x20,base+0x600);}
put(0x300,0xe59f0018,0xe2402003,0xe1a03000,0xe5b00000,0xe5b24003,0xeafffffe);
put(0x340,0xe59f0018,0xe5b00002,0xeafffffe);
put(0x380,0xe59f0018,0xe2402003,0x11a02004,0xe5b23004,0xeafffffe);
put(0x400,0xe59f0018,0xe28000ce,0xe53000ce,0xeafffffe);
put(0x440,0xe59f0018,0xe2800004,0xe5300002,0xeafffffe);
put(0x480,0xe59f2018,0xe2822001,0xe5320001,0xeafffffe);
fs.writeFileSync(d+"/fixture.gba",rom);
fs.writeFileSync(d+"/fixture.json",JSON.stringify({seeds:[0x300,0x340,0x380,0x400,0x440,0x480].map(x=>base+x),relocations:[]}));
JS
for mode in attached detached; do
  flags=(); [[ $mode == attached ]] || flags+=(--no-cartridge)
  node "$root/tools/recompiler.js" "$d/fixture.gba" 80 --java-dir "$d/$mode" --profile "$d/fixture.json" "${flags[@]}"
  "${j}javac" --release 8 -d "$d/$mode-classes" "$d/$mode/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ArmDerivedWritebackProbe.java"
done
"${j}java" -cp "$d/attached-classes" com.gba2apk.game.ArmDerivedWritebackProbe "$d/fixture.gba"
rm "$d/fixture.gba"
"${j}java" -cp "$d/detached-classes" com.gba2apk.game.ArmDerivedWritebackProbe
