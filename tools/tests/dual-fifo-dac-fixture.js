"use strict";
// Original guest ROM. Both routes active; after six VBlanks only B changes clock.
const fs=require("node:fs"),out=process.argv[2],b=Buffer.alloc(0x1000);
const w=(p,v)=>b.writeUInt32LE(v>>>0,p);let pc=0x200,pool=0x800;
const op=(v)=>{w(pc,v);pc+=4};
const lit=(r,v)=>{op(0xe59f0000|(r<<12)|(pool-pc-8));w(pool,v);pool+=4};
const br=(p,c=14)=>op((c<<28)|0x0a000000|(((p-pc-8)>>2)&0xffffff));
const store=(a,v,half=true)=>{lit(0,a);lit(1,v);op(half?0xe1c010b0:0xe5801000)};
const fill=(addr,words,level)=>{lit(0,addr);lit(1,128);lit(2,level*0x01010101);lit(3,(256-level)*0x01010101);
  const loop=pc;
  for(let i=0;i<words;i++)op(i<words/2?0xe4802004:0xe4803004);
  op(0xe2511001);br(loop,1);
};
w(0,0xea00007e);b[0xb2]=0x96; b.write("DUALFIFODAC",0xa0);
store(0x04000000,0x0403);lit(0,0x06000000);op(0xe1a0600f);op(0xe1a06c26);op(0xe1c060b0);
fill(0x03000000,16,20); fill(0x03002000,8,12);
store(0x04000084,0x80);store(0x04000082,0x330e);
if(process.argv[3]==="--psg"){
 store(0x04000080,0x2277);store(0x04000068,0xf080);store(0x0400006c,0x8000|1750);
}
for(const [base,src,dest] of [[0x040000bc,0x03000000,0x040000a0],[0x040000c8,0x03002000,0x040000a4]]){
 store(base,src,false);store(base+4,dest,false);store(base+8,0xb6400004,false);
}
store(0x04000100,0xfe00); store(0x04000104,0xf800);
store(0x04000102,0x80); store(0x04000106,0x80);
const frames=(n)=>{
 lit(4,0x04000006); op(0xe3a05000|n);
 const outer=pc;
 op(0xe1d400b0);op(0xe35000a0);br(outer,1);
 const leave=pc;
 op(0xe1d400b0);op(0xe35000a0);br(leave,0);
 op(0xe2555001);br(outer,1);
};
frames(6);
store(0x04000082,0x730e); // B now T1: 8192 Hz; waveform 1024 Hz becomes 256 Hz
frames(6);
store(0x04000082,0x330e); // both channels back to T0
op(0xeafffffe);
fs.writeFileSync(out,b);
