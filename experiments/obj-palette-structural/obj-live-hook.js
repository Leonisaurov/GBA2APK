"use strict";
const fs=require("node:fs"), path=require("node:path");
const {inspect}=require("./obj-inspect");
function admit(rom,start){
  const result=inspect(rom,start);
  if(!result.ok)throw Error("structural OBJ proof denied: "+result.reason);
  const owner=start-2;
  if(owner<0x080000c0||(result.source<start&&owner<result.source+512)||rom.readUInt16LE(owner-0x08000000)!==0x9503)
    throw Error("structural OBJ proof denied: owner STR r5/SP");
  // This module accepts neither manual color values nor named title profiles.
  // Only the proven BGR555 resource is parsed to separated color channels.
  const planes=[[],[],[]];
  for(let i=0;i<256;i++){
    const pixel=rom.readUInt16LE(result.source-0x08000000+2*i);
    for(let c=0;c<3;c++)planes[c].push((pixel>>>(c*5))&31);
  }
  const {source,destination,header,backedge:branch}=result;
  return {first:owner,source,destination,header,branch,planes};
}
function hook(plan,a,c){
  const {first,header,branch}=plan;
  if(c===null||a<first||a>branch)return c;
  if(a===header)return "R[3]=g.objLive.read(g);";
  if(a===branch){
    if((c.match(/goto gba_dispatch;/g)||[]).length!==1)throw Error("unexpected BNE emission");
    return c.replace("goto gba_dispatch;","g.objLive.retire(g,9); goto gba_dispatch;")+" g.objLive.clear();";
  }
  const step=a<header?(a-first)/2:4+(a-header)/2;
  return c+` g.objLive.retire(g,${step});`;
}
function emit(dir,plan){
  const {source,destination,header,planes}=plan;
  fs.writeFileSync(path.join(dir,"ObjLive.java"),`package com.gba2apk.game;
final class ObjLive {
  private static final int SRC=${source}, DST=${destination}, LOAD=${header};
  private static final byte[] RED={${planes[0].join(",")}}, GREEN={${planes[1].join(",")}}, BLUE={${planes[2].join(",")}};
  private int stage=-1,index=0;
  void clear(){stage=-1;index=0;}
  void before(int key){
    if(stage>=0 && stage!=3)clear();
    if(stage==3 && key!=(LOAD|1))clear();
  }
  private boolean tuple(int[] r,int i){return r[0]==256-i&&r[1]==SRC+2*i&&r[2]==DST+2*i;}
  void retire(Game g,int at){
    int[] r=g.R;
    if(!g.objLiveImeOff()||(g.CPSR&32)==0){clear();return;}
    if(stage==-1&&at==0&&r[5]==1){stage=0;return;}
    if(stage==0&&at==1&&r[0]==256){stage=1;return;}
    if(stage==1&&at==2&&r[0]==256&&r[1]==SRC){stage=2;return;}
    if(stage==2&&at==3&&tuple(r,0)){stage=3;return;}
    if(stage==at&&at>=5&&at<=8){
      int src=SRC+2*(index+(at>=7?1:0)),dst=DST+2*(index+(at>=6?1:0));
      if(r[0]==256-index-(at==8?1:0)&&r[1]==src&&r[2]==dst){stage++;return;}
    }
    if(stage==9&&at==9&&index<255&&g.R[15]==LOAD&&tuple(r,index+1)){index++;stage=3;return;}
    clear();
  }
  int read(Game g){
    if(stage!=3||!g.objLiveImeOff()||(g.CPSR&32)==0||!tuple(g.R,index)){clear();throw new IllegalStateException("unproved OBJ palette edge");}
    // The generated load is the only reader; after replacement it retires
    // inside the block, immediately before the original next instruction.
    stage=5;
    return RED[index]|GREEN[index]<<5|BLUE[index]<<10;
  }
}
`,{flag:"wx"});
}
module.exports={admit,hook,emit};
