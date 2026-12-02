"use strict";
// Over the old bridge cap, with one executable block unrelated to the dense data.
const fs=require("node:fs"),path=require("node:path"),dir=process.argv[2];
const first=0x300,count=524289,rom=Buffer.alloc(first+4*count+31);
rom.writeUInt32LE(0xea00007e,0);rom[0xb2]=0x96;
rom.writeUInt32LE(0xeafffffe,0x200);
for(let p=first;p<first+4*count;p+=4)rom.writeUInt32LE(0xe5d42000,p);
fs.writeFileSync(path.join(dir,"dense-words.gba"),rom);
