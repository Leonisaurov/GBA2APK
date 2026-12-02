"use strict";
const fs=require("node:fs"),output=process.argv[2],rom=Buffer.alloc(4096);
if (!output) throw Error("expected output path");
let pc=0x200,pool=0x340;
function word(x){rom.writeUInt32LE(x>>>0,pc);pc+=4;}
function literal(reg,value){
    word(0xe59f0000|(reg<<12)|(pool-pc-8));
    rom.writeUInt32LE(value>>>0,pool);pool+=4;
}
rom.writeUInt32LE(0xea00007e,0);rom[0xb2]=0x96;
literal(1,0x06010020);literal(2,0x05000202);literal(3,0x07000000);
literal(4,0x04000000);literal(5,0x00100014);
word(0xe5835000);word(0xe3a05001);word(0xe5835004);
literal(5,0x1000);word(0xe1c450b0);
literal(5,0x00001111);literal(6,0x11110000);
word(0xe3100002);word(0x11a05006);
for(let offset=0;offset<32;offset+=4)word(0xe5815000|offset);
literal(5,0x7c00);literal(6,0x03e0);
word(0xe3100001);word(0x11a05006);word(0xe1c250b0);word(0xeafffffe);
if(pc>0x340)throw Error("literal pool overlaps code");
fs.writeFileSync(output,rom);
