"use strict";
const fs=require("node:fs"),{consumer,admit}=require("./bg-hook");
const {admit:dimensions,corridors}=require("./dimensions");
const {admit:identity,comparisons}=require("./identity");
const BASE=0x08000000;
function fixture(which){
 const shift=which?0x40:0,p=0x160+shift,f=0x2c0+shift,o=0x500+shift,d=o+16,pool=(p+32)&~3;
 const rom=Buffer.alloc(0x3000),h=(a,v)=>rom.writeUInt16LE(v,a),w=(a,v)=>rom.writeUInt32LE(v,a);
 const lit=(a,r,k)=>h(a,0x4800|(r<<8)|((k-((a+4)&~3))/4));
 lit(p,2,pool);lit(p+2,3,pool+4);w(pool,BASE+d);w(pool+4,BASE+o);
 h(p+4,0x0028);const bl=p+(which?6:8);
 if(which){h(p-2,0xa955);}else{h(p+6,0x9905);h(p-4,0xa930);h(p-2,0x9105);}
 const a=f-(bl+4);h(bl,0xf000|((a>>12)&2047));h(bl+2,0xf800|((a>>1)&2047));
 h(bl+4,0x8aa8);h(bl+6,0x2800);h(bl+8,0xe7fe);
 consumer.forEach((v,i)=>h(f+i*2,v));
 for(const [off,words] of corridors)words.forEach((v,i)=>h(f+off+i*2,v));
 comparisons.forEach((v,i)=>h(f+0xd2+i*2,v));
 h(f+0x392,0xe7fe); // first Charblock match branches here
 h(0x200,0x7a18);h(0x202,0xe7fe); // distinct code, LDRB [r3,#8] must fail
 const width=which?64:32;
 w(d,BASE+0x700);w(d+4,BASE+0x900);w(d+8,width*width);h(d+12,width);h(d+14,width);
 h(o,0x0123+which);rom[o+2]=2+which;rom[o+3]=1+which;rom[o+4]=1;
 const arm=[0xe3a00010,0xe129f000,0xe59fd004,0xe59f3004,0xe12fff13,0x03007f00,
   (BASE+(which?p-2:p-4))|1];
 w(0,0xea00002e);rom[0xb2]=0x96;arm.forEach((v,i)=>w(0xc0+i*4,v));
 const plans=admit(rom,String(BASE+p));
 const proof=dimensions(rom,plans);
 require("node:assert/strict").equal(identity(rom,proof).picks[0].token,BASE+0x700);
 for(const mutate of [
   q=>q.writeUInt32LE(BASE+0x902,d), // points into cells
   q=>q.writeUInt32LE(BASE+f,d), // points into code
   q=>q.writeUInt16LE(0x7a11,f+0xf0), // identity compared vs dereferenced
 ]){
   const q=Buffer.from(rom);mutate(q);
   require("node:assert/strict").throws(()=>identity(q,proof),/unproved/);
 }
 for(const mutate of [
   q=>q.writeUInt16LE(16,d+12), q=>q.writeUInt16LE(256,d+14),
   q=>q.writeUInt32LE(width*width+1,d+8), q=>q.writeUInt32LE(BASE+0x2fff,d+4),
   q=>q.writeUInt16LE(0x8993,f+0x36),q=>q.writeUInt16LE(0x89d3,f+0x7e),
   q=>q.writeUInt16LE(0xd816,f+0x42)
 ]){
   const q=Buffer.from(rom);mutate(q);
   require("node:assert/strict").throws(()=>dimensions(q,plans),/unproved/);
 }
 for(const mutate of [
   q=>q[o+9]=1, q=>q[o+6]=1, q=>q[o+4]=0, q=>q[o+2]=4,
   q=>q.writeUInt16LE(0x7a57,f+8), q=>q.writeUInt32LE(BASE+o,d+4),
   q=>q.writeUInt32LE(BASE+o+1,pool+4),
 ]){
   const q=Buffer.from(rom);mutate(q);
   require("node:assert/strict").throws(()=>admit(q,String(BASE+p)),/unproved/);
 }
 return {rom,p,proof};
}
const q=fixture(Number(process.argv[3]));
fs.writeFileSync(process.argv[2],q.rom);
console.log(q.p+BASE);
