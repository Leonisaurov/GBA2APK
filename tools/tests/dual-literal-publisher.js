"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {execFileSync}=require("node:child_process"),{discoverSetterTargets}=require("../thumb-callback-catalog");
const BASE=0x08000000,root=path.resolve(__dirname,"../.."),jvm=process.argv.includes("--jvm");
const tmp=jvm?fs.mkdtempSync(path.join(process.env.TMPDIR||os.tmpdir(),"dual-literal-")):null;
try {
for(const [id,pub,owner,disp,r,v,take] of [[0,0x310,0x02001800,0,1,0,0xd100],[1,0x3a0,0x03001400,8,0,1,0xd000]]){
    const b=Buffer.alloc(0xe00),h=(a,v)=>b.writeUInt16LE(v,a),w=(a,v)=>b.writeUInt32LE(v>>>0,a),
        seq=(a,...v)=>v.forEach((x,j)=>h(a+2*j,x)),
        br=(a,t,op,mask)=>h(a,op|(((t-a-4)>>1)&mask)),
        bl=(a,t)=>{const d=t-a-4;seq(a,0xf000|((d>>12)&2047),0xf800|((d>>1)&2047));},
        lit=(a,r,p,value)=>{h(a,0x4800|(r<<8)|((p-((a+4)&~3))>>2));w(p,value);},
        boot=0x240,sched=pub+0x100,veneer=sched+0x40,ret=sched+0x80,
        q=pub+12,merge=pub+36+4*id,pool=pub+20,aPool=(merge+12)&~3,
        slot=owner+disp,flag=owner+0x80,selector=9+id,
        jumping=sched+0xa0+id*6,falling=sched+0xc0+id*8,jMark=0x34+id,fMark=0x64+id;
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,BASE+boot+1);w(0x20c,BASE+ret+1);
    h(boot,0xb500);bl(boot+2,pub);bl(boot+6,sched);seq(boot+10,0xbc02,0x4708);
    seq(pub,0xb500,0x0600,0x0e00);
    lit(q-6,2,pool,flag);seq(q-4,0x7010,0x2800|selector);
    br(q,merge-4,take,255);
    lit(q+2,r,pool+4,owner);lit(q+4,v,pool+8,BASE+jumping+1);
    br(q+6,merge,0xe000,2047);
    lit(merge-4,r,aPool,owner);lit(merge-2,v,aPool+4,BASE+falling+1);
    seq(merge,0x6000|(disp<<4)|(r<<3)|v,0xbc01,0x4700);
    h(sched,0xb500);lit(sched+2,0,sched+20,owner);seq(sched+4,0x6800|(disp<<4),0x2800,0xd001);
    bl(sched+10,veneer);seq(sched+14,0xbc02,0x4708);h(veneer,0x4700);
    seq(ret,0x2777,0xe7fe);
    seq(jumping,0xb500,0x2000|jMark,0xbc02,0x4708);
    seq(falling,0xb500,0x2000|fMark,0xbc02,0x4708);
    const has=(x,fn)=>discoverSetterTargets(x).has(BASE+fn+1);
    assert.deepEqual([...discoverSetterTargets(b)].sort((a,b)=>a-b),[BASE+jumping+1,BASE+falling+1]);
    for(const edit of [
        x=>x.writeUInt16LE(b.readUInt16LE(q)+1,q), // conditional enters after the owner load
        x=>x.writeUInt16LE(b.readUInt16LE(q+6)+1,q+6), // jump misses the shared STR
        x=>x.writeUInt16LE(0xe000,q),
        x=>x.writeUInt32LE(owner+4,pool+4),
        x=>x.writeUInt32LE(slot,pool), // state byte aliases callback
        x=>x.writeUInt16LE(0x7011,q-4),
        x=>x.writeUInt32LE(BASE+jumping,pool+8),
        x=>x.writeUInt32LE(BASE+merge+1,pool+8),
        x=>x.writeUInt32LE(BASE+falling,pool+8),
        x=>x.writeUInt16LE(0x4708,merge+4),
    ]){const bad=Buffer.from(b);edit(bad);assert.equal(has(bad,jumping),false);}
    const noOwner=Buffer.from(b);noOwner.writeUInt16LE(0x4708,veneer);assert.equal(discoverSetterTargets(noOwner).size,0);
    if(id){
        const gap=Buffer.from(b);gap.writeUInt16LE(0x2000,pool+12);assert.equal(has(gap,jumping),false);
    }
    if(!jvm)continue;
    const rom=path.join(tmp,"case-"+id+".gba"),out=path.join(tmp,"g"+id),classes=path.join(tmp,"c"+id),probe=path.join(tmp,"Probe.java");
    fs.writeFileSync(rom,b);
    execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),rom,"50","--java-dir",out,"--profile",path.join(root,"tools/profile-empty.json"),"--no-cartridge"],{stdio:"inherit"});
    fs.unlinkSync(rom);
    fs.writeFileSync(probe,`
package com.gba2apk.game;
final class Probe {
  public static void main(String[] args){
    int[] x=new int[args.length];for(int i=0;i<x.length;i++)x[i]=Integer.parseInt(args[i]);
    for(int choice=0;choice<2;choice++){
      Game g=new Game(new byte[0]);if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
      g.R[0]=(x[0]+choice)|0x100;g.R[14]=x[1]|1;
      g.stepFrame(700000);
      boolean jump=choice==x[2];
      if(g.R[15]!=x[1]+2||g.R[7]!=0x77||g.R[0]!=(jump?x[3]:x[4])||
         g.rw(x[5])!=(jump?x[6]:x[7])||g.rb(x[8])!=x[0]+choice)
        throw new AssertionError("wrong publisher arm or return choice="+choice+" pc="+g.R[15]+" marker="+g.R[0]+" returnMark="+g.R[7]+" owner="+g.rw(x[5])+" flag="+g.rb(x[8]));
      System.out.println("PASS real detached publisher and guarded BX ("+(jump?"jumping":"falling")+")");
    }
  }
}
`);
    const bin=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin"):"",java=bin?path.join(bin,"java"):"java",
        javac=bin?path.join(bin,"javac"):"javac",runtime=path.join(root,"java/src/com/gba2apk/game"),
        list=p=>fs.readdirSync(p).filter(f=>f.endsWith(".java")).map(f=>path.join(p,f));
    const args=["-d",classes,...list(out),...list(runtime),probe];
    try { execFileSync(javac,["--release","8",...args],{stdio:"inherit"}); }
    catch(e){if(e.code!=="ENOENT")throw e;execFileSync(java,["-Xmx500m","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",...args],{stdio:"inherit"});}
    execFileSync(java,["-cp",classes,"com.gba2apk.game.Probe",
        ...[selector,BASE+ret,take===0xd100?0:1,jMark,fMark,slot,BASE+jumping+1,BASE+falling+1,flag].map(String)],{stdio:"inherit"});
}
console.log("PASS two relocated dual-arm setter proofs and 23 rejected controls");
} finally {if(tmp)fs.rmSync(tmp,{recursive:true,force:true});}
