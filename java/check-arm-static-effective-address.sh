#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
extra=(); if [[ ${1:-} == --shift32-only ]];then extra+=(-Dgba2apk.shift32Only=true); fi
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d" <<'JS'
const fs=require("node:fs"),d=process.argv[2],rom=Buffer.alloc(0x710);
const w=(at,v)=>rom.writeUInt32LE(v>>>0,at),base=0x08000000;
w(0,0xea00007e);rom[0xb2]=0x96;w(0x200,0xeafffffe);
w(0x700,0xd34f8701);w(0x704,0x179c2f88);
function put(site,...ops){
  [0xe59f2028,...ops,0xeafffffe].forEach((op,n)=>w(site+4*n,op));
  w(site+0x30,base+0x700);
}
put(0x300,0xe3a03008,0xe7920023); // LSR immediate zero means LSR 32
put(0x340,0xe2822001,0xe3a03103,0xe7920043); // ASR 32 of c0000000 => -1
put(0x380,0xe2822002,0xe3e03003,0xe0934003,0xe7920063); // known C=1, RRX -4 => -2
put(0x3c0,0xe2822002,0xe3e03003,0xe2934001,0xe7920063); // same R3, C=0 changes address radically
put(0x400,0xe3a03002,0xe7920003); // unshifted reg +2, read base word rotated right 16
put(0x440,0xe3a03006,0xe7920003); // mutated index points to next physical word
put(0x480,0xe2822001,0x13a03103,0xe7920043); // ASR32 witness uses conditional MOV instead
fs.writeFileSync(d+"/fixture.gba",rom);
fs.writeFileSync(d+"/fixture.json",JSON.stringify({seeds:[0x300,0x340,0x380,0x3c0,0x400,0x440,0x480].map(x=>base+x),relocations:[]}));
JS
for mode in attached detached; do
  flags=(); [[ $mode == attached ]] || flags+=(--no-cartridge)
  node "$root/tools/recompiler.js" "$d/fixture.gba" 80 --java-dir "$d/$mode" --profile "$d/fixture.json" "${flags[@]}"
  "${j}javac" --release 8 -d "$d/$mode-classes" "$d/$mode/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ArmStaticEffectiveAddressProbe.java"
done
"${j}java" "${extra[@]}" -cp "$d/attached-classes" com.gba2apk.game.ArmStaticEffectiveAddressProbe "$d/fixture.gba"
rm "$d/fixture.gba"
"${j}java" "${extra[@]}" -cp "$d/detached-classes" com.gba2apk.game.ArmStaticEffectiveAddressProbe
