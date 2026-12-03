"use strict";
const fs=require("node:fs"),crypto=require("node:crypto");
const {fixture,p,entry,source,dst,n,ROM,proof}=require("./fixture");
const sum=b=>crypto.createHash("sha256").update(b).digest("hex");
function admit(rom,expected){
    // Isolated runner specifically authorizes only its own generated fixture.
    if(typeof expected!=="string"||sum(rom)!==expected||sum(fixture())!==expected)return null;
    const plan=proof(rom,p);
    if(!plan||plan.n!==n||plan.src!==ROM+source||plan.dst!==dst)return null;
    return {...plan,j:entry};
}
module.exports.admit=admit;
module.exports.hook=function(plan,pc,original){
 if(!plan||!original)return original;
 const {j,src,dst,n,ret}=plan,delta=pc-ROM-j;
 const shared=`R[14]==${ret}&&g.crtCopyQuiescent()&&(CPSR&63)==0x30`;
 const head=4-(src&3),bulk=(n-head)>>>2;
 const addr=src+n-4,out=dst+n-4;
 const lane={44:3,48:2,52:1,56:0}[delta];
 let guard, repl;
 if(lane!==undefined){
  guard=`R[0]==${dst}&&R[1]==${src}&&R[6]==${n}`;
  repl=`R[3]=${plan.bytes[lane]};`;
 }else if(delta===0x50){
  guard=`R[1]==${src}&&R[2]>=${src+head}&&R[2]<${src+head+bulk*4}&&((R[2]&3)==0)&&R[4]==${dst}+(R[2]-${src})&&R[5]==${bulk}-((R[2]-${src+head})>>>2)`;
  repl=`R[6]=NativeZigExperimental.word((R[2]-${src+head})>>>2);R[2]+=4;`;
 }else if(delta===0x6a){
  guard=`R[0]==${n}&&R[1]==${src}&&R[2]==${n-4}&&R[4]==${dst+head+bulk*4}&&R[5]==0`;
  repl=`R[3]=${plan.bytes[n-4]};`;
 }else if(delta===0x74||delta===0x78||delta===0xd2){
  guard=`R[0]==${out}&&R[1]==${addr}&&R[5]==0`;
  const lane=delta===0x74?3:delta===0x78?2:1;
  repl=`R[${lane===1?1:2}]=${plan.bytes[n-4+lane]};`;
 }else return original;
 return `if(${shared}&&${guard}){${repl}}else{${original}}`;
};
module.exports.emit=function(dir,p){
    const words=p.reads.filter(r=>r[1]===4).length;
    fs.writeFileSync(require("node:path").join(dir,"NativeZigExperimental.java"),
       `package com.gba2apk.game;
       final class NativeZigExperimental {
       static int word(int lane){
          if(lane<0||lane>=${words})throw new IllegalStateException("word outside proved Zig fixture");
          int a=4+4*lane;
          return b(a)|b(a+1)<<8|b(a+2)<<16|b(a+3)<<24;
       }
       static int b(int i){return (i*17+91)&255;}
       }`);
};
