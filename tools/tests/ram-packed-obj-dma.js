"use strict";
const fs=require("node:fs"),out=process.argv[2],rom=Buffer.alloc(1024);
let pc=0x200,pool=0x2c0;
function write(address,value){rom.writeUInt32LE(value>>>0,address);}
function emit(op){write(pc,op);pc+=4;}
function literal(reg,value){
    emit(0xe59f0000|(reg<<12)|(pool-pc-8));write(pool,value);pool+=4;
}
write(0,0xea00007e);rom[0xb2]=0x96;
// R4 carries guest selector: 0 disabled, 1 halfword, 2 word DMA.
emit(0xe1a04000);
literal(0,0x02000100);literal(1,0x02001000);
literal(2,0x00002030);emit(0xe5802000);
literal(2,0x008d118d);emit(0xe5802004);
emit(0xef140000); // Dynamic RLE from the guest-created EWRAM stream.
literal(0,0x040000d4);literal(1,0x02001000);emit(0xe5801000);
literal(1,0x06010020);emit(0xe5801004);
literal(1,0xa0000010);literal(2,0xa4000008);
emit(0xe3540002);emit(0x01a01002);
emit(0xe3540000);emit(0x03a01000);emit(0xe5801008);emit(0xeafffffe);
if(pc>0x2c0)throw Error("literal pool overlaps code");
fs.writeFileSync(out,rom);
