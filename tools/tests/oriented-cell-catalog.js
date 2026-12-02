"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {vramTileUploads,emit}=require("../vram-tile-uploads");
const COPY=require("../bounded-scalar-fields").armReferenceCopyBody();
const ROM=0x08000000;
for(let n=0;n<2;n++){
    const b=Buffer.alloc(0x10000),source=0x3000+n*0x1000,dest=0x03000800+n*0x1000,
        p=0x7000+n*0x1000,base=0x1800+n*0x400,count=5+n*2,v=p+0x100,
        rng=p+0x200,alloc=p+0x220,mod=p+0x240,rem=p+0x260,div=p+0x2a0,pool=p+0x44;
    const h=(a,x)=>b.writeUInt16LE(x,a),w=(a,x)=>b.writeUInt32LE(x>>>0,a),
        seq=(p,...ops)=>ops.forEach((op,i)=>h(p+2*i,op)),
        armBranch=(p,t,l=false)=>w(p,(l?0xeb000000:0xea000000)|(((t-p-8)>>2)&0xffffff));
    const bl=(p,t)=>{const d=(t-p-4)>>1;seq(p,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    COPY.forEach((op,i)=>w(source+4*i,op));
    const banks=[{source:ROM+source,dest,bytes:COPY.length*4,
        instructions:COPY.map((_,i)=>({offset:i*4,thumb:false,width:4}))}];
    const decode=rom=>vramTileUploads(rom,banks);
    seq(p-40,0x2100|count);seq(p-34,0x000c,0x9100);seq(p-26,0x0007,0x2020);
    seq(p-18,0x2303,0x00a1,0x403b,0x18c9,0x4b00|((pool-((p-6)&~3))/4),
        0x0149,0x18c9,0x2220,0x0006);
    seq(p+4,0x9b02,0x2b00,0xd000);w(pool,ROM+base);
    for(const [site,target] of [[p-44,rng],[p-38,mod],[p-30,rng],[p-22,alloc],[p,v],[alloc+2,rng]])bl(site,target);
    seq(rng,0x4770);seq(alloc,0xb510);seq(alloc+6,0xbc10,0xbc02,0x4708);
    w(v,0xe7fd4778);w(v+4,0xe51ff004);w(v+8,dest+56);
    w(mod,0xe7fd4778);armBranch(mod+4,rem);
    [0xe3510000,0x0a000000,0xe92d4003,0,0xe8bd4006,0xe0030092,0xe0411003,0xe12fff1e]
        .forEach((op,i)=>w(rem+i*4,op));
    armBranch(rem+12,div,true);
    [0xe2512001,0x012fff1e,0x3a000000,0xe1500001,0x9a000000,0xe1110002]
        .forEach((op,i)=>w(div+i*4,op));
    for(let i=0;i<count*4;i++){
        const layout=i%4===1?[1,2,5,9]:i%4===3?[4,5,6,10]:[0,4,8,12];
        layout.forEach((cell,j)=>h(base+32*i+2*cell,17+16*((i+j)%23)));
    }
    const result=decode(b),plan=result.gridPlans[0];
    assert.equal(result.gridPlans.length,1);assert.equal(plan.count,count);assert.equal(plan.records.length,count*4);
    assert.equal(plan.bytes,undefined);assert.equal(plan.source,ROM+base);assert(result.gridSites.has(dest+72));
    for(let i=0;i<count*4;i++){
        const half=new Array(16).fill(0);
        for(const cell of plan.records[i])half[cell&15]=cell>>>4;
        assert.deepEqual(half,Array.from({length:16},(_,j)=>b.readUInt16LE(base+i*32+2*j)));
    }
    for(const [at,value,width] of [[p-40,0x2100|count+1,2],[p-14,0x433b,2],[v+8,dest+52,4],
        [rem+24,0xe0431001,4],[base+2,0x0031,2],[base+2*16*count*4-8,0x0122,2]]){
        const q=Buffer.from(b);q["writeUInt"+(8*width)+"LE"](value,at);
        assert.equal(decode(q).gridPlans.length,0);
    }
    const neighbor=Buffer.from(b);neighbor.writeUInt16LE(0x5123,base+32*count*4);
    assert.deepEqual(decode(neighbor).gridPlans[0],plan);
    if(process.argv[2]){
        const folder=path.join(process.argv[2],String(n));fs.mkdirSync(folder,{recursive:true});
        emit(folder,result.dispatches,result.gridPlans,result.edgePlans,result.pointerPlans);
        fs.writeFileSync(path.join(folder,"CellCatalogProbe.java"),`package com.gba2apk.game;
class Game{
 final int[] R=new int[16]; int piece,turn;
 int rw(int a){if(a==R[13])return piece;if(a==R[13]+12)return turn;throw new IllegalArgumentException();}
}
public final class CellCatalogProbe {
 public static void main(String[] args){
  Game g=new Game();int[] r=g.R;int base=${ROM+base};
  r[0]=0x02001200;r[6]=r[0];r[13]=0x03004000;r[14]=${(ROM+p+4)|1};
  for(int record=0;record<${count*4};record++){
   g.piece=record/4;g.turn=(record&3)|0x1234;r[1]=base+record*32;r[6]=r[0];
   if(!NativeVramTiles.Grid0.matches(g))throw new AssertionError("valid record "+record);
   NativeVramTiles.Grid0.apply(g);
   if(r[1]!=base+(record+1)*32||NativeVramTiles.Grid0.matches(g))throw new AssertionError("neighbor");
   int[] want={${Array.from({length:count*4*8},(_,i)=>"0x"+b.readUInt32LE(base+4*i).toString(16)).join(",")}};
   for(int i=0;i<8;i++)if(r[3+i]!=want[record*8+i])throw new AssertionError("bad cell packing");
  }
  r[6]=r[0];g.piece=${count};g.turn=0;r[1]=base+32*4*g.piece;
  if(NativeVramTiles.Grid0.matches(g))throw new AssertionError("outside table");
  g.piece=1;r[1]=base+128;r[0]++;
  if(NativeVramTiles.Grid0.matches(g))throw new AssertionError("unaligned dest");
 }
}
`);
    }
}
console.log("PASS relocated shape orientation catalogs with exact typed records and bounded neighbors");
