"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),
    {neighborTilePlans,emit}=require("../vram-tile-uploads"),ROM=0x08000000;
const cases=[
    [[0x4644,0x00f6,0x444e,0x44b4,0x2c26,0xdc0a,0x6806,0x1e74,0x4326,0x9c12,0x0ff6,0x4326,0x2401,0x4066,0x0636,0x0e36,0x44b4],
     [0x4665,0x00ad,0x46ac,0x9d10,0x46a9,0x44cc,0x4665,0x6e6d,0x46ac,0x9d0f,0x46a9,0x44cc,0x4664,null,0x007e,0x5374],7,13],
    [[0x00db,0x4463,0x469c,0x9b02,0x44b4,0x2b26,0xdc0d,0x9b07,0x9c06,0x189b,0x591b,0x1e5e,
      0x9c12,0x4333,0x0fdb,0x4323,0x2401,0x4063,0x061b,0x0e1b,0x449c],
     [0x4665,0x00ad,0x46ac,0x9d10,0x4643,0x46a8,0x44c4,0x4665,0x6e6d,0x46ac,0x9d0f,0x46a8,0x44c4,0x4664,null,0x0046,0x5374],8,14]
];
for(const [i,[pub,base]] of [[0x280,0x994],[0x2a6,0xb34]].entries()){
    const img=Buffer.alloc(0x1200),pc=pub+12,pubPool=(pub+0x30)&~3,
          lift=(a,r,l)=>0x4800|(r<<8)|((l-((a+4)&~3))>>>2),
          put=(p,xs)=>xs.forEach((x,j)=>img.writeUInt16LE(x,p+2*j));
    put(pub,[0x2300,0x1a52,0x9206,0x4642,0x9312,0x930e,lift(pc,3,pubPool),0x9310,0x464b,0x465c,0x46d1,0x46ab,0x46c2]);
    img.writeUInt32LE(ROM+base,pubPool);
    const readPC=[];
    for(const [j,[prev,seq,read,out]] of cases.entries()){
        const a=pub+0x126+0x160*j,pool=(a+0x52)&~3;
        put(a-2*prev.length,prev);
        put(a,seq.map((x,k)=>x??lift(a+2*k,5,pool)));
        img.writeUInt32LE(0x0600a800+0x800*i,pool);
        readPC.push(ROM+a+2*read);
        const bad=Buffer.from(img);bad.writeUInt32LE(0x06010000,pool);assert.equal(neighborTilePlans(bad).length,0);
    }
    const entries=Array.from({length:16},(_,j)=>((j+2)<<2)|((j&3)<<10));
    for(const [j,x] of entries.entries())img.writeUInt32LE(x,base+100+4*j);
    img.writeUInt32LE(ROM+0x1000,base+164);
    const result=neighborTilePlans(img);
    assert.deepEqual(result[0].reads.map(x=>x.pc),readPC);
    assert.deepEqual(result[0].reads.map(x=>x.index),[7,-1]);
    assert.deepEqual(result[0].entries,entries);
    for(const [at,v] of [[pub+14,0x9311],[readPC[0]-ROM,0x6e2d],[readPC[1]-ROM-8,0x46a9],
                          [pub+0x126-4,0x0e76]]){
        const bad=Buffer.from(img);bad.writeUInt16LE(v,at);assert.equal(neighborTilePlans(bad).length,0);
    }
    const bad=Buffer.from(img);bad.writeUInt32LE(0x1000,base+112);assert.equal(neighborTilePlans(bad).length,0);
    const neighbor=Buffer.from(img);neighbor.writeUInt32LE(0xcafebeef,base+164);
    assert.deepEqual(neighborTilePlans(neighbor),result);
    if(process.argv[2]){
        const dir=path.join(process.argv[2],String(i));fs.mkdirSync(dir);emit(dir,[],[],[],[],[],result);
        fs.writeFileSync(path.join(dir,"Probe.java"),`package com.gba2apk.game;
class Game{int[] R=new int[16];int slot;int copyStackWord(int n){if(n!=64)throw new AssertionError();return slot;}}
class Probe{public static void main(String[] args){
Game g=new Game();int base=${ROM+base};g.slot=base;
for(int carrier:new int[]{8,9})for(int j=0;j<16;j++){
 int column=carrier==8?-1:7;g.R[carrier]=base;g.R[7]=18;
 g.R[0]=-22; // signed screen coordinate, independent of the packed descriptor index
 g.R[5]=g.R[12]=base+4*j;
 int v=NativeVramTiles.Neighbor0.descriptor(g,carrier,column);
 if(v!=((j+2)<<2|((j&3)<<10)))throw new AssertionError("value");
 if(carrier==8){
  if(NativeVramTiles.Neighbor0.descriptor(g,carrier,0)!=-1)throw new AssertionError("unproved register role");
  g.R[5]=g.R[12]=base+4*j+1;if(NativeVramTiles.Neighbor0.descriptor(g,carrier,column)!=-1)throw new AssertionError("unaligned descriptor");
  g.R[5]=g.R[12]=base+4*j;g.R[carrier]=base+4;
  if(NativeVramTiles.Neighbor0.descriptor(g,carrier,column)!=-1)throw new AssertionError("other carrier");
  g.R[carrier]=base;
 }else{
  if(NativeVramTiles.Neighbor0.descriptor(g,carrier,-1)!=-1)throw new AssertionError("unproved column bypass");
  g.R[7]=-22;if(NativeVramTiles.Neighbor0.descriptor(g,carrier,column)!=-1)throw new AssertionError("first corridor guard");
  g.R[7]=18;
 }
 g.R[12]+=4;if(NativeVramTiles.Neighbor0.descriptor(g,carrier,column)!=-1)throw new AssertionError("mask");
 g.R[5]=g.R[12]=base+64;if(NativeVramTiles.Neighbor0.descriptor(g,carrier,column)!=-1)throw new AssertionError("pointer neighbor");
 g.R[5]=g.R[12]=base+4*j;g.slot=base+4;
 if(NativeVramTiles.Neighbor0.descriptor(g,carrier,column)!=-1)throw new AssertionError("other frame");
 g.slot=base;
}}}`);
    }
}
console.log("PASS neighbor tile/flip rows, two readers and relative index 16 excluded");
