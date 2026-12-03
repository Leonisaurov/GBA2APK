"use strict";
const { inspect }=require("./mixed");
const A=require("node:assert/strict"), BASE=0x08000000;
function fixture(body,commit,exit) {
  const rom=Buffer.alloc(2048), pool=0x640;
  const words=[
    0x250c,0x435d,0x1945,0x892e,0x2e00,0,
    0x7aaa,0xcd28,0x2400,0,0x8004,0x0004,0x3c0a,0x6023,
    0x1f83,0x601d,0x1e83,0x801e,0x07d2,0,0,0,0
  ];
  const pos=i=>body+i*2;
  const branch=(i,target,op,mask)=>words[i]=op|(((target-pos(i)-4)>>1)&mask);
  const lit=(i,r,a)=>words[i]=0x4800|(r<<8)|((a-((pos(i)+4)&~3))>>>2);
  branch(5,exit,0xd000,255); lit(9,0,pool); lit(19,2,pool+4);
  branch(20,commit,0xd100,255); lit(21,2,pool+8);
  branch(22,commit,0xe000,2047);
  words.forEach((w,i)=>rom.writeUInt16LE(w,pos(i)));
  rom.writeUInt16LE(0x8002,commit); rom.writeUInt16LE(0x4770,exit);
  rom.writeUInt32LE(0x040000de,pool);
  rom.writeUInt32LE(0x8400,pool+4);
  rom.writeUInt32LE(0x18158000,pool+8); // arbitrary high half ignored by STRH
  return {rom,pos,pool};
}
for(const [p,c,d] of [[0x3e0,0x390,0x460],[0x4c2,0x520,0x45c]]) {
  const r=inspect(fixture(p,c,d).rom,BASE+p);
  A.equal(r.ok,true,JSON.stringify(r));
  A.equal(r.commit,BASE+c); A.equal(r.zeroUnitsExit,BASE+d);
  A.deepEqual(r.modes,[0x8000,0x8400]); A.deepEqual(r.widths,[4,4,2,1]);
}
function bad(regex,mutate){
  const f=fixture(0x3e0,0x390,0x460);mutate(f);
  const r=inspect(f.rom,BASE+0x3e0);A.equal(r.ok,false);A.match(r.reason,regex);
}
function change(i,h){ return f=>f.rom.writeUInt16LE(h,f.pos(i)); }
bad(/LDRH/,change(3,0x68ae));
bad(/LDRB/,change(6,0x896a));
bad(/SAD destination/,change(12,0x3c06));
bad(/STRH at CNT_L/,change(17,0x601e));
bad(/mode bit/,change(18,0x0792));
bad(/mode-0/,f=>f.rom.writeUInt32LE(0x8400,f.pool+8));
bad(/CNT_H destination/,f=>f.rom.writeUInt32LE(0x040000dc,f.pool));
bad(/unshared commit/,f=>f.rom[f.pos(22)]++);
bad(/STRH at CNT_H/,f=>f.rom.writeUInt16LE(0x6002,0x390));
bad(/flag clobber/,change(19,0x2200));
console.log("PASS two relocated mixed-width Thumb transfer bodies; 10 negatives; evidence only");
