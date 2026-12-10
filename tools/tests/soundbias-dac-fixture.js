"use strict";
// Original guest: signed square from FIFO A, silent PSG primes fixed frontend mixing.
const fs=require("node:fs"), out=process.argv[2], mode=Number(process.argv[3]), level=Number(process.argv[4]);
if(!Number.isInteger(mode)||mode<0||mode>3||!Number.isInteger(level)||level<1||level>63)throw Error("mode/level");
const b=Buffer.alloc(0x1000);
const w=(p,v)=>b.writeUInt32LE(v>>>0,p);let pc=0x200,pool=0x800;
const op=(v)=>{w(pc,v);pc+=4};
const lit=(r,v)=>{op(0xe59f0000|(r<<12)|(pool-pc-8));w(pool,v);pool+=4};
const br=(p,c=14)=>op((c<<28)|0x0a000000|(((p-pc-8)>>2)&0xffffff));
const store=(a,v,half=true)=>{lit(0,a);lit(1,v);op(half?0xe1c010b0:0xe5801000)};
w(0,0xea00007e);b[0xb2]=0x96;b.write("SOUND BIAS",0xa0);
// Visible boot address high byte: distinguish cartridge 0x08 from multiboot 0x02.
store(0x04000000,0x0403);lit(0,0x06000000);
op(0xe1a0600f);op(0xe1a06c26);op(0xe1c060b0);
lit(0,0x03000000);lit(1,128);lit(2,level*0x01010101);lit(3,(256-level)*0x01010101);
const loop=pc;
for(let i=0;i<16;i++)op(i<8?0xe4802004:0xe4803004);
op(0xe2511001);br(loop,1);
store(0x04000084,0x80);
store(0x04000088,0x200|(mode<<14));
store(0x04000082,0x304);store(0x04000080,0x0000);
store(0x04000068,0x1080);store(0x0400006c,0x8000|1750);
store(0x040000bc,0x03000000,false);store(0x040000c0,0x040000a0,false);store(0x040000c4,0xb6400004,false);
store(0x04000100,0xfe00);store(0x04000102,0x80);
op(0xeafffffe);fs.writeFileSync(out,b);
