"use strict";
const assert=require("node:assert/strict"),fs=require("fs"),os=require("os"),path=require("path");
const {actorBitmapReleaseSites,emit}=require("../sprite-layout"),B=0x08000000;
for(const [z,bitmap] of [[0,0x02008b04],[0x400,0x0201cd48]]){
  function fixture(){
    const rom=Buffer.alloc(4096);
    const H=(p,...x)=>x.forEach((v,i)=>rom.writeUInt16LE(v,z+p+2*i));
    const W=(p,v)=>rom.writeUInt32LE(v,z+p);
    H(0x100,0xb5f0,0x1c05,0x303e,0x7801,0x2001,0x4008,0x2800,0xd025,0x1c28,0x303f,0x7801,0x2040,0x4008,0x2800,0xd11b,0x68e8,
      0x8882,0x0952,0x88a8,0x0580,0x0d81,0x188c,0x1c0b,0x42a3,0xd211,0x480c,
      0x4684,0x2607,0x2701,0x08da,0x4462,0x1c18,0x4030,0x1c39,0x4081,0x7810,0x4388,0x7010,0x1c58,0x0400,0x0c03,0x42a3,0xd3f1,0x1c28,
      0xf000,0xf800|((0x180-0x158-4)>>1),0xbcf0,0xbc01,0x4700);
    W(0x164,bitmap);H(0x180,0x4770);
    H(0x200,0xb5f0,0x464f,0x4646,0xb4c0,0x0400,0x0c04,0x2c00,0xd122,0x480c,0x8803,0x480c,0x4283,0xd811,0x4f0c,
      0x2607,0x1c04,0x2501,0x08da,0x19d2,0x1c18,0x4030,0x1c29,0x4081,0x7810,0x4388,0x7010,0x1c58,0x0400,0x0c03,0x42a3,0xd9f1,0x2000);
    W(0x244,bitmap-2);W(0x248,1023);W(0x24c,bitmap);
    return {rom,H,W};
  }
  assert.deepEqual([...actorBitmapReleaseSites(fixture().rom)],[[B+z+0x120,"R[2]=NativeSpriteLayout.actorReleaseSize(g,R[0]);"]]);
  for(const fail of [
    ({H})=>H(0x10e,0xd024),({H})=>H(0x11e,0x68e9),({H})=>H(0x122,0x095a),({H})=>H(0x128,0x0d80),
    ({H})=>H(0x150,0x7011),({H})=>H(0x154,0xd3f0),({W})=>W(0x164,bitmap+4),
    ({W})=>W(0x248,1024),({W})=>W(0x244,bitmap-4),({H})=>H(0x230,0x4308),({H})=>H(0x158,0xe000)
  ]){
    const f=fixture();fail(f);assert.equal(actorBitmapReleaseSites(f.rom).size,0,fail.toString());
  }
}
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-bitmap-release-test."));
try{
  emit(tmp,[],null,[],new Map(),{records:new Map(),tables:new Map(),images:{entries:new Map([[B+0x900,{bytes:128,from:B+0xa00}]]),art:new Map()}});
  const java=fs.readFileSync(path.join(tmp,"NativeSpriteLayout.java"),"utf8");
  assert.match(java,/actorReleaseSize\(Game g,int p\)\{return actorImage\(g,p,true,true\);\}/);
  assert.match(java,/return size\?\(release\?g.readProvedCartHalf\(p\+4,128\):128\):0x8000a00/);
  assert.match(java,/return size\?g.ldrh\(p\+4\):g.rw\(p\)/);
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
console.log("sprite bitmap release: two relocated owners, 22 denials, proved halfword and original fallback");
