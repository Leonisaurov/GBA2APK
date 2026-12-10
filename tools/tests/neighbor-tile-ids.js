"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),
    {neighborTileIds,emit}=require("../vram-tile-uploads"),ROM=0x08000000;
for(const [i,[p,o]] of [[0x220,0x910],[0x2e2,0xabc]].entries()){
    const b=Buffer.alloc(0x2200),base=ROM+o,gfx=ROM+0x1400,pool=(p+0x190)&~3;
    const load=(a,r,k)=>0x4800|r<<8|(k-((a+4)&~3))/4,put=(a,ops)=>ops.forEach((v,j)=>b.writeUInt16LE(v,a+2*j));
    b.writeUInt32LE(base,pool); b.writeUInt32LE(gfx,pool+4);
    const ids=Array.from({length:24},(_,j)=>(j*5+7)%24);
    ids.forEach((v,j)=>b.writeUInt16LE(v,o+52+2*j));
    b.writeUInt32LE(0xfedcba98,o+100);
    const d=p+0x20,s=p+0x60,g=p+0x90;
    put(p,[load(p,2,pool),0x1b86,0x9207]);
    put(d,[0x25f7,0x3f0b,0x00ad,0x42af,0xd806,load(d+10,7,pool),0x1100,0x0040,0x183f,0x8eb8,0x3080,0x4681]);
    put(s,[0x20f7,0x3c0b,0x0080,0x4284,0xd807,0x9807,0x4680,0x1109,0x0049,0x4441,0x8e89,0x3180,0x4688]);
    put(g,[load(g,2,pool),0x111b,0x005b,0x18d2,0x8e91,load(g+10,3,pool+4),0x0149,0xe009]);
    put(g+36,[0x18c9,0x2208,0x0030]);
    const r=neighborTileIds(b,base),expected=[d+18,s+20,g+8].map(x=>x+ROM);
    assert.deepEqual(r.ids,ids);
    assert.deepEqual(r.idReads.map(x=>x.pc).sort((a,b)=>a-b),expected);
    assert.equal(r.idReads.find(x=>x.pc===ROM+s+20).slot,28);
    assert.equal(r.idReads.find(x=>x.pc===ROM+g+8).graphics,true);
    assert.equal(r.idReads.find(x=>x.pc===ROM+d+18).idx,0);
    for(const [off,opcode,invalid] of [[p+4,0x9208,s+20],[d+18,0x6eb8,d+18],[g+12,0x0109,g+8],
                                         [g+2,0x091b,g+8],[g+14,0xe008,g+8],[s+10,0x9806,s+20]]){
        const wrong=Buffer.from(b);wrong.writeUInt16LE(opcode,off);
        assert.ok(!neighborTileIds(wrong,base).idReads.some(x=>x.pc===ROM+invalid));
    }
    const duplicate=Buffer.from(b);duplicate.writeUInt16LE(ids[1],o+52);
    assert.equal(neighborTileIds(duplicate,base).ids,undefined);
    const neighbor=Buffer.from(b);neighbor.writeUInt32LE(0x12345678,o+100);
    assert.deepEqual(neighborTileIds(neighbor,base),r);
    if(process.argv[2]){
        const out=path.join(process.argv[2],String(i));fs.mkdirSync(out);
        emit(out,[],[],[],[],[],[{base,entries:Array(16).fill(0),...r}]);
        fs.writeFileSync(path.join(out,"TileIdProbe.java"),`package com.gba2apk.game;
class Game{final int[] R=new int[16]; int copyStackWord(int n){return 0;}}
class TileIdProbe{public static void main(String[] a){
int b=${base};
for(int i=0;i<24;i++){
 int addr=b+2*i,id=(i*5+7)%24;
 if(NativeVramTiles.Neighbor0.mapTileId(addr,b)+128!=id+128)throw new AssertionError("map");
 if(NativeVramTiles.Neighbor0.graphicsTileId(addr,b)*32!=id*32)throw new AssertionError("graphics index");
 if(NativeVramTiles.Neighbor0.mapTileId(addr+1,b)!=-1||NativeVramTiles.Neighbor0.graphicsTileId(addr,b+4)!=-1)
  throw new AssertionError("width or owner");
}
if(NativeVramTiles.Neighbor0.mapTileId(b+48,b)!=-1||NativeVramTiles.Neighbor0.graphicsTileId(b-2,b)!=-1)
 throw new AssertionError("neighbor");
}}`);
    }
}
console.log("PASS map and graphics tile ID select; relocated direct/stack sources and excluded adjacent mask descriptor");
