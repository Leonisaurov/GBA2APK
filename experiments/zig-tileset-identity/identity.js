"use strict";
const fs=require("node:fs"),path=require("node:path"),{translateThumb}=require("./arm");
const BASE=0x08000000, SITE=0xd2;
// From MapLayerData+0 LDR through canonical identity/null comparisons.
// Repeated descriptor reads and future uses must pass independent proofs.
const comparisons=[
 0x6813,0x2200,0x9314,0x2b00,0x9208,0x46b4,0x4665,0x9004,
 0xd100,0xe155,0x7c22,0x07d3,0xd005,0x6822,0x9e14,0x42b2,0x9a08,
 0xd100,0xe14c,0x7c62,0x07d6,0xd006,0x9c17,0x6864,0x9a14,0x4294,
 0x9c17,0xd100,0xe0c9,0x960f,0x9c17,0x7ca4,0x07e6,0x9c17,0xd008,
 0x9c17,0x68a4,0x9a14,0x4294,0x9c17,0x46ac,0x4662,0xd100,0xe133,0x9617,
 0x0026,0x7ce4,0x07e0,0xd004,0x68f4,0x9a14,0x4294,0xd100,0xe127,
 0x0032,0x3214,0x2b00,0x46b4,0x4664,0xd118
];
function admit(rom,dims){
  function deny(){throw Error("unproved TileSet identity");}
  if(!dims?.picks?.length)deny();
  const {entry}=dims,p=entry-BASE+SITE;
  if(p<0xc0||p+2*comparisons.length>rom.length||
     !comparisons.every((h,i)=>rom.readUInt16LE(p+2*i)===h&&
       translateThumb(h,BASE+p+2*i,null)!==null))deny();
  const picks=dims.picks.map(d=>{
    const q=d.data-BASE,t=rom.readUInt32LE(q),off=t-BASE;
    const cells=rom.readUInt32LE(q+4)-BASE,bytes=rom.readUInt32LE(q+8)*2;
    const alias=(a,n,b,m)=>a<b+m&&b<a+n;
    // Primary ROM only, no raw contents or delegated cartridge range.
    if(off<0xc0||off%4||off+4>rom.length||
       alias(off,4,cells,bytes)||alias(off,4,q,16)||
       alias(off,4,entry-BASE,SITE+comparisons.length*2))deny();
    return {data:d.data,link:d.link,token:t};
  });
  return {entry,picks};
}
function hook(p,site,c){
  if(c===null)return c;
  const k=site-p.entry;
  if(k===0x4e||k===0x7e){
    if(!c.includes("g.mapDims.value();"))throw Error("missing certified width handoff");
    return c.replace("g.mapDims.value();","g.mapDims.value(); g.tilesetIdentity.arm(g);");
  }
  if(k!==SITE)return c;
  return `if(g.tilesetIdentity.accept(g)){R[3]=g.tilesetIdentity.take();}else{${c}}`;
}
function emit(dir,p){
  fs.writeFileSync(path.join(dir,"TileSetIdentity.java"),`package com.gba2apk.game;
final class TileSetIdentity {
  private static final int ENTRY=${p.entry};
  private static final int[] DATA={${p.picks.map(x=>x.data)}},LINK={${p.picks.map(x=>x.link)}},
    TOKEN={${p.picks.map(x=>x.token)}};
  private int owner=-1,sp,pending;
  void clear(){owner=-1;pending=0;}
  void arm(Game g){
    clear();
    if(g.bgOptionImeOff()&&(g.CPSR&63)==0x30)
      for(int i=0;i<DATA.length;i++)if(g.R[2]==DATA[i]&&g.R[14]==LINK[i]){
        owner=i;sp=g.R[13];return;
      }
  }
  void before(int key){
    if(owner<0)return;
    switch((key&~1)-ENTRY){case 0x54:case 0x56:case 0x86:case 0xca:
      if((key&1)!=0)return;
    default:clear();}
  }
  boolean accept(Game g){
    final int i=owner;clear();
    if(i<0||g.R[2]!=DATA[i]||g.R[14]!=LINK[i]||g.R[13]!=sp||
       !g.bgOptionImeOff()||(g.CPSR&63)!=0x30)return false;
    pending=TOKEN[i];return true;
  }
  int take(){
    if(pending==0)throw new IllegalStateException("unproved opaque TileSet identity");
    final int token=pending;pending=0;return token;
  }
}`,{flag:"wx"});
}
module.exports={admit,hook,emit,comparisons};
