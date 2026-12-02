#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d" <<'JS'
const fs=require("node:fs"),d=process.argv[2],rom=Buffer.alloc(0x606);
const w=(p,v)=>rom.writeUInt32LE(v>>>0,p),seeds=[];
w(0,0xea00007e);rom[0xb2]=0x96;w(0x200,0xeafffffe);
w(0x600,0xd34f8701);rom.writeUInt16LE(0x9912,0x604);
function fixture(site,offset,extra,base=0x600){
  const literal=site+0x20;
  w(site,0xe59f0000|(literal-(site+8)));
  w(site+4,0xe2402003); // SUB r2,r0,#3
  w(site+8,extra);      // unrelated op, or conditional clobber of derived register
  w(site+12,0xe5923000|offset);
  w(site+16,0xeafffffe);
  w(literal,0x08000000+base);
  seeds.push(0x08000000+site);
}
fixture(0x300,3,0xe3a05071); // aligned base-3+3
fixture(0x340,4,0xe3a05071); // base+1 byte lane: aligned word rotated by 8
fixture(0x380,3,0x11a02004); // MOVNE r2,r4: on taken arm, reads unrelated WRAM
fixture(0x3c0,3,0xe3a05071,0x605); // incomplete physical word even after align
fs.writeFileSync(d+"/fixture.gba",rom);
fs.writeFileSync(d+"/fixture.json",JSON.stringify({seeds,relocations:[]}));
JS
for mode in attached detached; do
  flags=(); [[ $mode == attached ]] || flags+=(--no-cartridge)
  node "$root/tools/recompiler.js" "$d/fixture.gba" 80 --java-dir "$d/$mode" --profile "$d/fixture.json" "${flags[@]}"
  "${j}javac" --release 8 -d "$d/$mode-classes" "$d/$mode/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ArmDerivedWordProbe.java"
done
"${j}java" -cp "$d/attached-classes" com.gba2apk.game.ArmDerivedWordProbe "$d/fixture.gba"
rm "$d/fixture.gba"
"${j}java" -cp "$d/detached-classes" com.gba2apk.game.ArmDerivedWordProbe
