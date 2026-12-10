"use strict";
const fs=require("node:fs"),out=process.argv[2],a=+process.argv[3],b=+process.argv[4],bias=+process.argv[5],ctrl=+process.argv[6];
const rom=Buffer.alloc(0x1000);let pc=0x200,pool=0x800;
const w=(i,x)=>rom.writeUInt32LE(x>>>0,i),op=x=>{w(pc,x);pc+=4};
const lit=(r,v)=>{op(0xe59f0000|(r<<12)|(pool-pc-8));w(pool,v);pool+=4};
const put=(addr,v,half=true)=>{lit(0,addr);lit(1,v);op(half?0xe1c010b0:0xe5801000)};
w(0,0xea00007e);rom[0xb2]=0x96;rom.write("SOUND LEVEL",0xa0);
for(const [samples,src,dma,dst] of [[a,0x03001000,0x040000bc,0x040000a0],[b,0x03002000,0x040000c8,0x040000a4]]) {
 const value=(samples&255)*0x01010101;
 put(src,value,false);
 put(dma,src,false);put(dma+4,dst,false);put(dma+8,0xb7400004,false);
}
put(0x04000084,0x80); put(0x04000088,bias); put(0x04000082,ctrl);
put(0x04000100,0xfe00);put(0x04000102,0x80);
op(0xeafffffe);fs.writeFileSync(out,rom);
