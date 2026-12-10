"use strict";
// Deliberately many data matches, but only one executable block.
const fs=require("node:fs"),path=require("node:path"),dir=process.argv[2];
const first=0x300, matches=524289, end=first+2*matches, rom=Buffer.alloc(end+34);
rom.writeUInt32LE(0xea00007e,0);rom[0xb2]=0x96;
rom.writeUInt32LE(0xeafffffe,0x200);
rom.fill(Buffer.from([0xfa,0x43]),first,end);
fs.writeFileSync(path.join(dir,"dense-halfwords.gba"),rom);
