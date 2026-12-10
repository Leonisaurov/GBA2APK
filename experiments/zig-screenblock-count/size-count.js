"use strict";
const fs=require("node:fs"),path=require("node:path"),{translateThumb}=require("./arm");
const BASE=0x08000000;
const kernel=[0x9214,0x9816,0x9510,0x4068,0x0780,0x0f00,null,0x5810,0x2221,0x1a12,0x9217];
const expected=e=>(1+(e&1))*(1+((e>>>1)&1));
function admit(rom,entry){
  const p=entry-BASE,fit=(a,n)=>Number.isInteger(a)&&a>=0xc0&&a+n<=rom.length;
  const aliases=(a,n,b,m)=>a<b+m&&b<a+n;
  function fail(){throw Error("unproved screenblock count geometry");}
  if(!Number.isInteger(entry)||entry%2||!fit(p,22))fail();
  for(const [i,v] of kernel.entries()){
    const h=rom.readUInt16LE(p+i*2);
    if((v===null?(h&0xff00)!==0x4a00:v!==h)||!translateThumb(h,entry+i*2,null))fail();
  }
  const a=p+12, pool=((a+4)&~3)+(rom.readUInt16LE(a)&255)*4;
  if(!fit(pool,4)||aliases(pool,4,p,22))fail();
  const table=rom.readUInt32LE(pool)-BASE;
  if(!fit(table,16)||table%4||aliases(table,16,p,22)||aliases(table,16,pool,4))fail();
  const biases=[0,1,2,3].filter(b=>[0,1,2,3].every(i=>rom.readUInt32LE(table+i*4)===expected(i^b)));
  if(biases.length!==1)fail();
  return {entry,bias:biases[0],table:BASE+table};
}
function hook(p,site,c){
  if(c===null)return c;
  const offset=site-p.entry;
  if(offset===0)return c+" g.sizeCount.begin(g);";
  if(offset===2)return c+" g.sizeCount.tag(g);";
  if(offset===14)return `if(g.sizeCount.consume(g)){R[0]=g.sizeCount.value();}else{${c}}`;
  return c;
}
function emit(dir,p){
  fs.writeFileSync(path.join(dir,"SizeCount.java"),`package com.gba2apk.game;
final class SizeCount {
  private static final int BIAS=${p.bias},TABLE=${p.table};
  private int sp,stage,geometry,pending=-1;
  void clear(){stage=0;pending=-1;}
  private boolean live(Game g){return (g.CPSR&63)==0x30&&g.sizeCountImeOff()&&g.R[5]==BIAS;}
  void begin(Game g){clear();if(live(g)){sp=g.R[13];stage=1;}}
  void tag(Game g){
    if(stage!=1||!live(g)||g.R[13]!=sp||g.R[0]<0||g.R[0]>3){clear();return;}
    geometry=g.R[0];stage=2;
  }
  boolean consume(Game g){
    if(stage!=2||!live(g)||g.R[13]!=sp||g.R[2]!=TABLE||g.R[0]!=4*(geometry^BIAS)){
      clear();return false;
    }
    stage=0;pending=geometry;return true;
  }
  int value(){
    if(pending<0)throw new IllegalStateException("unproved screenblock count");
    int e=pending;pending=-1;
    return (1+(e&1))*(1+((e>>>1)&1));
  }
}
`,{flag:"wx"});
}
module.exports={admit,hook,emit,kernel,expected};
