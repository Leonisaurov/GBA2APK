"use strict";
const fs=require('node:fs'),path=require('node:path');
const {translateThumb}=require('./arm');
const ROM=0x08000000;
const consumer=[0xb5f0,0xaf03,0xb098,0x9117,0x7a59,0x7a1c,0x9408,0x79dc,0x9414,
 0x791c,0x9411,0x78dd,0x789c,0x9415,0x881c,0x9406,0x799c,0x2602,0x07e4,0x9213,0x9507,
 0xd002,0x795b,0x9316,0xe011,0x1c73,0x9316,0x89d3];
function prove(b,p){
 const h=i=>b.readUInt16LE(i),word=i=>b.readUInt32LE(i),fit=(i,n)=>i>=0xc0&&i+n<=b.length;
 function lit(i,r){const op=h(i),pool=((i+4)&~3)+(op&255)*4;if((op>>>8)!==(0x48|r)||!fit(pool,4))throw Error();return [pool,word(pool)-ROM];}
 try{
 const [dataLit,d]=lit(p,2),[optLit,o]=lit(p+2,3),bl=p+((h(p+6)&0xff00)===0x9900?8:6),hi=h(bl),lo=h(bl+2);
 if(h(p+4)!==0x0028||(bl===p+6&&(h(p-2)&0xff00)!==0xa900)||
   (hi&0xf800)!==0xf000||(lo&0xf800)!==0xf800||h(bl+4)!==0x8aa8||h(bl+6)!==0x2800)return null;
 const f=bl+4+((hi<<21)>>9)+(lo&2047)*2;
 if(!fit(f,2*consumer.length)||!consumer.every((v,i)=>h(f+2*i)===v&&translateThumb(v,ROM+f+2*i,null)!==null)||!fit(o,10)||!fit(d,16)||(o&1)||(d&3))return null;
 let intervals=[[bl===p+6?p-2:p,16],[f,2*consumer.length],[dataLit,4],[optLit,4],[o,10],[d,16]];
 let tiles=word(d)-ROM, cells=word(d+4)-ROM,n=word(d+8),w=h(d+12),height=h(d+14);
 if(![32,64].includes(w)||![32,64].includes(height)||n!==w*height||!fit(tiles,4)||(tiles&3)||!fit(cells,2*n)||(cells&1))return null;
 intervals.push([tiles,4],[cells,2*n]);
 if(intervals.some(([x,n],i)=>intervals.slice(0,i).some(([y,m])=>x<y+m&&y<x+n)))return null;
 // Exact subset: explicit priority, inferred size and auto-placement.
 const bg=b.readUInt8(o+2),priority=b.readUInt8(o+3),collisionMask=h(o);
 if(bg>3||priority>3||b.readUInt8(o+4)!==1||
    [5,6,7,8,9].some(i=>b.readUInt8(o+i)!==0))return null;
 return {call:ROM+bl,link:(ROM+bl+4)|1,entry:ROM+f,data:ROM+d,options:ROM+o,bg,priority,collisionMask};
 }catch{return null;}
}
// (consumer offset, destination register, typed offset, access width)
const fields=[[8,1,9,1],[10,4,8,1],[14,4,7,1],[18,4,4,1],
 [22,5,3,1],[24,4,2,1],[28,4,0,2],[32,4,6,1]];
function admit(rom,arg) {
  if(typeof arg!=="string")throw Error("candidate owners required");
  const candidates=arg.split(",").map(Number);
  const plans=candidates.map(a=>Number.isInteger(a)&&a%2===0?prove(rom,a-ROM):null);
  if(!plans.length||plans.length>16||plans.some(p=>p===null)||
     new Set(plans.map(p=>p.call)).size!==plans.length||new Set(plans.map(p=>p.entry)).size!==1)
    throw Error("unproved BG option owner or disagreement");
  return plans;
}
function hook(plans,a,c) {
  if(c===null)return c;
  const owner=plans.findIndex(p=>p.call===a);
  if(owner!==-1){
    if((c.match(/goto gba_dispatch;/g)||[]).length!==1)throw Error("unexpected BG BL emission");
    return c.replace("goto gba_dispatch;",`g.bgOptionLease.begin(g,${owner}); goto gba_dispatch;`);
  }
  const field=fields.findIndex(([pc])=>plans[0].entry+pc===a);
  if(field===-1)return c;
  const [,reg,offset,width]=fields[field];
  return `if(g.bgOptionLease.consume(g,${field},${offset},${width})){R[${reg}]=g.bgOptionLease.typedField();}else{${c}}`;
}
function emit(dir,plans) {
  fs.writeFileSync(path.join(dir,"BgOptionLease.java"),`package com.gba2apk.game;
final class BgOptionLease {
  private static final int ENTRY=${plans[0].entry};
  private static final int[] LINK={${plans.map(p=>p.link).join(",")}}, DATA={${plans.map(p=>p.data).join(",")}},
    OPTIONS={${plans.map(p=>p.options).join(",")}}, BG={${plans.map(p=>p.bg).join(",")}},
    PRIORITY={${plans.map(p=>p.priority).join(",")}}, COLLISION={${plans.map(p=>p.collisionMask).join(",")}};
  private static final int[] OFF={9,8,7,4,3,2,0,6}, WIDTH={1,1,1,1,1,1,2,1};
  private int owner=-1,step=0,sp=0,pending=-1,pendingOwner=-1;
  void clear(){owner=-1;pending=-1;pendingOwner=-1;}
  private boolean bound(Game g,int i){
    int[] r=g.R;
    return i>=0&&i<LINK.length&&g.bgOptionImeOff()&&(g.CPSR&63)==0x30&&
      r[14]==LINK[i]&&r[2]==DATA[i]&&r[3]==OPTIONS[i];
  }
  void begin(Game g,int i){
    clear();
    if(bound(g,i)&&g.R[15]==ENTRY) {owner=i;step=0;sp=g.R[13]-116;}
  }
  void before(int key){
    if(owner>=0&&(step!=0||key!=(ENTRY|1)))clear();
  }
  boolean consume(Game g,int n,int offset,int width){
    if(!bound(g,owner)||g.R[13]!=sp||pending>=0||n!=step||n>=8||OFF[n]!=offset||WIDTH[n]!=width){
      clear();return false;
    }
    pending=n;pendingOwner=owner;
    if(++step==8)owner=-1;
    return true;
  }
  int typedField(){
    int n=pending,i=pendingOwner;
    pending=-1;pendingOwner=-1;
    if(n<0||i<0)throw new IllegalStateException("unproved BG option field");
    switch(n) {
      case 3:return 1; // explicit priority
      case 4:return PRIORITY[i];
      case 5:return BG[i];
      case 6:return COLLISION[i];
      default:return 0; // inferred size and automatic placement, validated absent
    }
  }
}
`,{flag:"wx"});
}
module.exports={admit,hook,emit,consumer};
