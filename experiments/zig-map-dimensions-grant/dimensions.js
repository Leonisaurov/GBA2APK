"use strict";
const fs=require("node:fs"),path=require("node:path"),{translateThumb}=require("./arm");
const BASE=0x08000000;
// Exact size-inference/control windows, in two disjoint Thumb corridors.
// The dead manual-layout branch and the TileSet allocation are not hooked.
const corridors=[
 [0x32,[0x1c73,0x9316,0x89d3,0x2400,0x2201,0x2b20,0x46b4,0x4665,0xd817,
   0x9216,0x46ac,0x4666,0xd916,0x9a13,0x8993,0x2b20,0xd800,0x9516,
   0x9d15,0x9c17,0x2303,0x9312,0x401d,0x3454,0x5d63,0x07db,0xd00e]],
 [0x74,[0x46ac,0x4666,0xd8e8,0x0025,0x9a13,0x8993,0x2b20,0xd9e7,0xe7e7,
   0x2301,0x9310,0x5563,0x07c9,0x46ac,0x4663,0xd01a]],
 [0xca,[0x9305,0x9c17,0x0021,0x3120,0x6813]]
];
const HEIGHT=0x36,WIDE=0x4e,SHORT=0x7e;
function admit(rom,opts){
  if(!opts?.length)throw Error("map dimensions require typed options candidates");
  function fail(){throw Error("unproved bounded map dimensions");}
  const entry=opts[0].entry,root=entry-BASE;
  const fit=(a,n)=>Number.isInteger(a)&&a>=0xc0&&a+n<=rom.length;
  const overlap=(a,n,b,m)=>a<b+m&&b<a+n;
  const dec=(a,w)=>fit(a,2)&&rom.readUInt16LE(a)===w&&translateThumb(w,BASE+a,null)!==null;
  if(!corridors.every(([a,words])=>words.every((op,i)=>dec(root+a+i*2,op))))fail();
  const picks=opts.map(o=>{
    const d=o.data-BASE;
    if(o.entry!==entry||!fit(d,16)||(d&3)||!fit(o.options-BASE,10))fail();
    const tile=rom.readUInt32LE(d)-BASE,cells=rom.readUInt32LE(d+4)-BASE,n=rom.readUInt32LE(d+8);
    const w=rom.readUInt16LE(d+12),h=rom.readUInt16LE(d+14);
    if(![32,64].includes(w)||![32,64].includes(h)||n!==w*h||!fit(cells,n*2)||cells%2||
       !fit(tile,4)||tile%4)fail();
    for(const [a,m] of [[d,16],[o.options-BASE,10],[cells,n*2],[tile,4]])
      if(corridors.some(([off,words])=>overlap(a,m,root+off,words.length*2)))fail();
    // The two literals that supply identity may not be continuation bytes.
    const c=o.call-BASE;
    for(const p of [c-8,c-6,c-4]) {
      if(!fit(p,2))fail();
      const x=rom.readUInt16LE(p);
      if((x&0xfe00)!==0x4a00)continue; // LDR R2 or R3 literal only
      const address=((p+4)&~3)+(x&255)*4;
      if(corridors.some(([off,words])=>overlap(address,4,root+off,words.length*2)))fail();
    }
    return {data:o.data,link:o.link,w,h};
  });
  return {entry,picks,offsets:[HEIGHT,WIDE,SHORT]};
}
function hook(plan,site,c) {
  if(c===null)return c;
  const k=site-plan.entry;
  if(k===0x20){
    if(!c.includes("g.bgOptionLease.typedField();"))throw Error("missing final BG field handoff");
    return c.replace("g.bgOptionLease.typedField();","g.bgOptionLease.typedField(); g.mapDims.arm(g);");
  }
  if(!plan.offsets.includes(k))return c;
  return `if(g.mapDims.take(g,${k})){R[3]=g.mapDims.value();}else{${c}}`;
}
function emit(dir,p){
  const ok=[0x22,0x32,0x38,0x4c,0x74,0x7a];
  fs.writeFileSync(path.join(dir,"MapDims.java"),`package com.gba2apk.game;
final class MapDims {
  private static final int ENTRY=${p.entry};
  private static final int[] DATA={${p.picks.map(x=>x.data)}},LINK={${p.picks.map(x=>x.link)}},
    W={${p.picks.map(x=>x.w)}},H={${p.picks.map(x=>x.h)}};
  private int owner=-1,sp,stage,pending=-1;
  void clear(){owner=-1;pending=-1;}
  void arm(Game g){
    clear();
    if(!g.bgOptionImeOff()||(g.CPSR&63)!=0x30)return;
    for(int i=0;i<DATA.length;i++)if(g.R[2]==DATA[i]&&g.R[14]==LINK[i]){
      owner=i;sp=g.R[13];stage=0;return;
    }
  }
  void before(int key){
    if(owner<0)return;
    switch((key&~1)-ENTRY){
      ${ok.map(k=>"case "+k+":").join("")} if((key&1)!=0)return;
      default: clear();
    }
  }
  boolean take(Game g,int offset){
    final int i=owner;
    if(i<0||pending>=0||g.R[2]!=DATA[i]||g.R[14]!=LINK[i]||g.R[13]!=sp||
       !g.bgOptionImeOff()||(g.CPSR&63)!=0x30){clear();return false;}
    if(stage==0&&offset==${HEIGHT}){pending=H[i];stage=1;return true;}
    if(stage==1&&offset==(H[i]>32?${WIDE}:${SHORT})){pending=W[i];owner=-1;return true;}
    clear();return false;
  }
  int value(){
    if(pending<0)throw new IllegalStateException("unproved map dimension read");
    int v=pending;pending=-1;return v;
  }
}`,{flag:"wx"});
}
module.exports={admit,hook,emit,corridors};
