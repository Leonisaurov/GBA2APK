#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d" <<'JS'
const fs=require("node:fs"),dir=process.argv[2],b=Buffer.alloc(0x380);
const w=(p,...xs)=>xs.forEach((x,i)=>b.writeUInt32LE(x>>>0,p+4*i));
const h=(p,...xs)=>xs.forEach((x,i)=>b.writeUInt16LE(x,p+2*i));
b[0xb2]=0x96;
w(0,0xea00002e);
w(0xc0,0xe59f0000,0xe12fff10,0x08000101);
h(0x100,0xe7fe); // main: Thumb loop
w(0x120,0xeafffffe); // alternate interrupted context: ARM loop
// Isolate Game and generated ISA operations from startup copy discovery.
// Snapshot IE/IF, isolate and ACK one bit, update BIOS IRQ flags, look
// up the installed callback, and bridge IRQ -> System -> IRQ.
w(0x200,0xe3a00301,0xe5b01200,0xe0011821,0xe2612000,0xe0011002,
  0xe1c010b2,0xe5302208,0xe1822001,0xe0c020b8,0xe3a00409,0xe38008af,
  0xe0020190,0xe1a02e22,0xe59f3030,0xe7933102,0xe3530000,0x012fff1e,
  0xe14f2000,0xe321f09f,0xe92d4004,0xe1a00001,0xe1a0e00f,0xe12fff13,
  0xe8bd4004,0xe321f092,0xe169f002,0xe12fff1e,0x03001000);
// First callback replaces the second slot while running as guest Thumb.
h(0x300,0x4902,0x4a03,0x63ca,0x4770);
w(0x30c,0x03001000,0x08000341);
h(0x320,0x4770); // obsolete callback, must not be invoked
h(0x340,0x4770); // newly installed callback
fs.writeFileSync(dir+"/probe.gba",b);
fs.writeFileSync(dir+"/profile.json",JSON.stringify({
  seeds:[0x08000101,0x08000120,0x08000200,0x0800025c,0x08000301,0x08000321,0x08000341],
  relocations:[]
}));
JS
node "$root/tools/recompiler.js" "$d/probe.gba" 120 --profile "$d/profile.json" --java-dir "$d/generated" --no-cartridge
"${j}javac" --release 8 -d "$d/classes" "$d/generated/"*.java \
  "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/MutableIrqProbe.java"
rm "$d/probe.gba"
"${j}java" -cp "$d/classes" com.gba2apk.game.MutableIrqProbe
