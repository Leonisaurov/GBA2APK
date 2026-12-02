"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {vramTileUploads,emit}=require("../vram-tile-uploads");
const COPY=require("../bounded-scalar-fields").armReferenceCopyBody();
const ROM=0x08000000;
for(let n=0;n<2;n++){
    const b=Buffer.alloc(0x8000),src=0x3000,dst=0x03000400,p=0x1800+n*0x100,base=0x5000+n*0x200,
        len=n?24:12,indices=Array.from({length:len},(_,i)=>(5*i+1)%len);
    const h=(a,x)=>b.writeUInt16LE(x,a),w=(a,x)=>b.writeUInt32LE(x>>>0,a);
    COPY.forEach((x,i)=>w(src+i*4,x));
    const banks=[{source:ROM+src,dest:dst,bytes:COPY.length*4,
        instructions:COPY.map((_,i)=>({offset:4*i,thumb:false,width:4}))}];
    const decode=b=>vramTileUploads(b,banks);
    const ops=[0x4699,null,0x00bf,0x4467,0x251e,0x469a,0x46a4,null,0x9700,0x002a,
        0x9900,0x3a1e,0xe00d,0x4648,0x091b,0x005b,0x5a1b,0x3380,0x19db,0x041b,
        0x0c1b,0x0050,0x3201,0x5383,0x3102,0x42aa,0xd016,0x880b,0x2b00,0xd0f6,
        0x4644,0x1e58,0x4020,0x4664,0x6aa4,0x0307,0x2c0a,0xdce6,0x3c07,0x2c01,
        0xd91b,0x3701,0x043b,0x0050,0x0c1b,0x3201,0x5383,0x3102,0x42aa,0xd1e8,
        0x9b00,0x3220,0x333c,0x0015,0x9300,0x4552,0xd1cf];
    ops.forEach((x,i)=>x!==null&&h(p-32+i*2,x));
    const pool=p+0x88,lit=(at,r,pool,value)=>{
        h(at,0x4800|(r<<8)|((pool-((at+4)&~3))/4));w(pool,value);
    };
    lit(p-34,3,pool,ROM+base);lit(p-30,3,pool+4,0x29e);lit(p-18,6,pool+8,0x0600c800);
    indices.forEach((x,i)=>h(base+2*i,x));
    h(base+2*len,indices[0]);h(base+2*len+2,0xfefe);
    const result=decode(b),plan=result.edgePlans[0];
    assert.equal(result.edgePlans.length,1);assert.equal(plan.site,ROM+p);
    assert.deepEqual(plan.indices,indices);
    assert.equal(result.edgeSites.size,0); // lookup does not admit any tile bytes
    assert.ok(result.edgeLookupSites.has(ROM+p));
    for(const [at,x] of [[p-6,0x4640],[p-4,0x08db],[p+0x1a,0xd1f6],[p+0x46,0x321e],[base,31],[base+2*len-2,31]]){
        const q=Buffer.from(b);q.writeUInt16LE(x,at);assert.equal(decode(q).edgePlans.length,0);
    }
    const q=Buffer.from(b);q.writeUInt16LE(0x1234,base+2*len+2);assert.deepEqual(decode(q).edgePlans[0],plan);
    if(process.argv[2]){
        const dir=path.join(process.argv[2],String(n));fs.mkdirSync(dir,{recursive:true});
        emit(dir,[],[],result.edgePlans,[]);
        fs.writeFileSync(path.join(dir,"TagRowProbe.java"),`package com.gba2apk.game;
class Game{
 final int[] R=new int[16]; int row=0x02000600,tag;
 int rh(int a){if(a!=R[1])throw new AssertionError();return tag;}
 int rw(int a){if(a!=R[13])throw new AssertionError();return row;}
}
public class TagRowProbe{
 public static void main(String[] args){
  Game g=new Game();int[] r=g.R;
  r[0]=r[9]=${ROM+base};r[10]=0x29e;r[5]=30;r[13]=0x03004000;r[2]=23;r[1]=g.row+2*r[2];
  int[] expect={${indices.join(",")}};
  for(int i=0;i<expect.length;i++){
   r[3]=2*i;g.tag=(i<<4)|3;
   if(!NativeVramTiles.Edge0.matchesIndex(g)||NativeVramTiles.Edge0.index(i)!=expect[i])
    throw new AssertionError("wrong graphics index");
  }
  for(int end:new int[]{62,0x29e-32}){
   r[5]=end;r[2]=end-30+23;r[3]=2;g.tag=16;
   if(!NativeVramTiles.Edge0.matchesIndex(g))throw new AssertionError("subsequent physical row");
   r[2]=end;if(NativeVramTiles.Edge0.matchesIndex(g))throw new AssertionError("row bound");
  }
  r[5]=30;r[2]=23;
  r[3]=2*expect.length;if(NativeVramTiles.Edge0.matchesIndex(g))throw new AssertionError("neighbor");
  r[3]=2;g.tag=16;r[1]+=2;if(NativeVramTiles.Edge0.matchesIndex(g))throw new AssertionError("wrong column");
  r[1]-=2;r[9]+=2;if(NativeVramTiles.Edge0.matchesIndex(g))throw new AssertionError("wrong owner");
  r[9]=r[0];g.tag=32;if(NativeVramTiles.Edge0.matchesIndex(g))throw new AssertionError("stale tag");
 }
}
`);
    }
}
console.log("PASS two relocated closed tile-index permutations and strict row lookup");
