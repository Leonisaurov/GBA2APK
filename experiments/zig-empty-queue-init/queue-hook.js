"use strict";
const fs=require("node:fs"),path=require("node:path");
const {proof,slices}=require("./queue-copy-proof");
const BASE=0x08000000;
function admit(rom,caller){
    const p=proof(rom,caller-BASE);
    if(!p||p.n!==212||p.src%4||p.dst%4)throw Error("missing bound queue initializer");
    // 16 empty 12-byte descriptors + head/tail/count/used=0 + one u32 limit.
    // Decode and compare each typed field, then discard raw read data.
    for(let i=0;i<208;i+=4)
        if(rom.readUInt32LE(p.src-BASE+i)!==0)throw Error("queue initializer is not empty");
    const limit=rom.readUInt32LE(p.src-BASE+208);
    if(limit===0||limit>0x7fffffff)throw Error("invalid typed queue budget");
    const j=BASE+p.j, allowed=slices.flatMap(([offset,ops])=>ops.map((_,i)=>j+offset+i*2));
    return {src:p.src,dst:p.dst,n:p.n,ret:p.ret,j,caller,limit,allowed};
}
function hook(plan,pc,original){
    if(original===null)return original;
    const {j,src,dst,n,ret,caller}=plan, delta=pc-j;
    if(pc===caller+12){
        if((original.match(/goto gba_dispatch;/g)||[]).length!==1)throw Error("unexpected BL emission");
        return original.replace("goto gba_dispatch;","g.queueInit.begin(g); goto gba_dispatch;");
    }
    if(delta===0xdc){
        if(!original.includes("goto gba_dispatch;"))throw Error("unexpected BX emission");
        return "g.queueInit.clear(); "+original;
    }
    const shared=`R[14]==${ret}&&g.queueBootstrapImeOff()&&(CPSR&63)==0x30`;
    const tail=src+n-4,out=dst+n-4;
    const lane={44:3,48:2,52:1,56:0}[delta];
    let guard,repl,check;
    if(lane!==undefined){
        guard=`R[0]==${dst}&&R[1]==${src}&&R[6]==${n}`;
        check=`${3-lane},${lane}`; repl=`R[3]=g.queueInit.b(${lane});`;
    }else if(delta===0x50){
        const id=`((R[2]-${src+4})>>>2)`;
        guard=`R[1]==${src}&&R[2]>=${src+4}&&R[2]<${src+n}&&((R[2]&3)==0)&&R[4]==${dst}+(R[2]-${src})&&R[5]==52-${id}`;
        check=`4+${id},R[2]-${src}`;
        repl=`R[6]=g.queueInit.w(R[2]-${src});R[2]+=4;`;
    }else if(delta===0x6a){
        guard=`R[0]==${n}&&R[1]==${src}&&R[2]==${n-4}&&R[4]==${dst+n}&&R[5]==0`;
        check="56,208";repl="R[3]=g.queueInit.b(208);";
    }else if(delta===0x74||delta===0x78||delta===0xd2){
        guard=`R[0]==${out}&&R[1]==${tail}&&R[5]==0`;
        const ln=delta===0x74?3:delta===0x78?2:1;
        check=`${60-ln},${208+ln}`;
        repl=`R[${ln===1?1:2}]=g.queueInit.b(${208+ln});`;
    }else return original;
    return `if(${shared}&&${guard}&&g.queueInit.take(${check})){ ${repl} }else{g.queueInit.clear(); ${original}}`;
}
function emit(dir,p){
    fs.writeFileSync(path.join(dir,"QueueInit.java"),`package com.gba2apk.game;
final class QueueInit {
    private static final int LIMIT=${p.limit};
    private int next=-1, pending=-1, width=0;
    void clear(){next=-1;pending=-1;width=0;}
    void begin(Game g){
      clear();
      int[] r=g.R;
      if(g.queueBootstrapImeOff()&&(g.CPSR&63)==0x30&&
         r[15]==${p.j}&&r[14]==${p.ret}&&r[0]==${p.dst}&&r[1]==${p.src}&&r[2]==212)next=0;
    }
    void before(int dispatch){
      if(next<0)return;
      switch(dispatch){ ${p.allowed.map(x=>"case "+(x|1)+":").join("")} break;
      default: clear(); }
    }
    boolean take(int step,int offset){
      int expected=step<4?3-step:step<56?4+4*(step-4):step==56?208:268-step;
      if(next<0||pending>=0||next!=step||step>=60||offset!=expected){clear();return false;}
      pending=offset;width=step>=4&&step<56?4:1;next++;return true;
    }
    private void consume(int offset,int lane){
      if(pending!=offset||width!=lane){clear();throw new IllegalStateException("unproved queue initializer lane");}
      pending=-1;width=0;
    }
    int b(int offset){consume(offset,1);return offset<208?0:(LIMIT>>>((offset-208)*8))&255;}
    int w(int offset){consume(offset,4);return offset<208?0:LIMIT;}
}
`,{flag:"wx"});
}
module.exports={admit,hook,emit};
