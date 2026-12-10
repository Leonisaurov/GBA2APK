#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d" <<'JS'
const fs=require("node:fs"),d=process.argv[2],rom=Buffer.alloc(0x610);
const w=(at,v)=>rom.writeUInt32LE(v>>>0,at),base=0x08000000;
w(0,0xea00007e);rom[0xb2]=0x96;w(0x200,0xeafffffe);
w(0x600,0x00000080);w(0x604,0x179c2f88);
function put(site,index){
  [
    0xe59f0028,0xe2402008,0xe2400001,0xe1a03002,0xe3a04000|index,
    0xe79000a4,0xe3500080,0x13811010,0xe7920104,0xeafffffe
  ].forEach((op,n)=>w(site+4*n,op));w(site+0x30,base+0x600);
}
put(0x300,2);put(0x380,3);
fs.writeFileSync(d+"/fixture.gba",rom);
fs.writeFileSync(d+"/fixture.json",JSON.stringify({seeds:[0x300,0x380].map(x=>base+x),relocations:[]}));
JS
for mode in attached detached; do
  flags=(); [[ $mode == attached ]] || flags+=(--no-cartridge)
  node "$root/tools/recompiler.js" "$d/fixture.gba" 80 --java-dir "$d/$mode" --profile "$d/fixture.json" "${flags[@]}"
  "${j}javac" --release 8 -d "$d/$mode-classes" "$d/$mode/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ArmDerivedRegisterWordProbe.java"
done
"${j}java" -cp "$d/attached-classes" com.gba2apk.game.ArmDerivedRegisterWordProbe "$d/fixture.gba"
rm "$d/fixture.gba"
"${j}java" -cp "$d/detached-classes" com.gba2apk.game.ArmDerivedRegisterWordProbe
