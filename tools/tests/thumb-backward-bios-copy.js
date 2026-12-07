"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const project=path.resolve(__dirname,"../.."),B=0x08000000;
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
const files=d=>fs.readdirSync(d).filter(f=>f.endsWith(".java")).sort().map(f=>path.join(d,f));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-back-bios-"));
function fixture(second,n,variant){
    const rom=Buffer.alloc(0x670);
    const boot=second?0xf0:0xc0,leaf=second?0x25e:0x180,lit=second?0x320:0x2b0,source=second?0x534:0x480;
    const dest=second?0x03001202:0x02001300,ownerDest=second?0x02004504:0x03002800;
    const [base,target,r,callReg]=second?[7,3,5,8]:[1,0,2,6];
    const w=(a,v)=>rom.writeUInt32LE(v>>>0,a),h=(a,v)=>rom.writeUInt16LE(v,a);
    const arm=(a,to,r)=>w(a,0xe59f0000|(r<<12)|(to-a-8));
    w(0,0xea000000|((boot-8)>>2));rom[0xb2]=0x96;
    arm(boot,boot+40,callReg);w(boot+4,0xe1a0e00f);w(boot+8,0xe12fff10|callReg);w(boot+40,B+leaf+1);
    const fast=n===4,values=[B+source+(variant==="different-owner"?0x20:0),ownerDest,0x01000008];
    for(const [i,r] of (fast?(second?[2,0,1]:[0,1,2]):(second?[1,0]:[0,1])).entries()){
        arm(boot+12+4*i,boot+44+4*r,r);w(boot+44+4*r,values[r]);
    }
    const svc=boot+(fast?24:20),terminal=svc+4;
    w(svc,variant==="no-owner"?0xe1a00000:fast?0xef0c0000:0xef140000);
    const jump=(at,to)=>0xea000000|(((to-at-8)>>2)&0xffffff);
    w(terminal,variant==="source-code"?jump(terminal,source):
        variant==="alternate-leaf"?jump(terminal,leaf+4):0xeafffffe);
    for(const [i,[reg,val]] of (second?[[target,dest],[base,B+source]]:[[base,B+source],[target,dest]]).entries()){
        const p=leaf+2*i,slot=lit+4*i;
        h(p,0x4800|(reg<<8)|((slot-((p+4)&~3))>>2));w(slot,val);
    }
    const payload=Array.from({length:fast?4:(variant==="wider-owner"?n+4:n)-5},(_,i)=>i===2?0xee:(53+i*29+(second?7:0))&255);
    const data=fast?payload:[0x30,payload.length,0,0,payload.length-1,...payload];
    rom.set(data,source);
    if(variant==="different-owner")rom.set(data,source+0x20);
    let at=leaf+4;
    for(let chunk=0;chunk<n;chunk+=4)for(let l=3;l>=0;l--,at+=4){
        const off=chunk+l;
        h(at,0x7800|((variant==="lane-order"&&off===2?1:off)<<6)|(base<<3)|r);
        h(at+2,0x7000|(off<<6)|(target<<3)|r);
    }
    h(at,variant==="wrong-return"?0x4700:0x4770);
    return {rom,leaf,data,payload,dest,ownerDest,source,terminal,svc,fast};
}
function compile(f,mode){
    const dir=fs.mkdtempSync(path.join(tmp,"run-")),rom=path.join(dir,"in.gba"),audit=path.join(dir,"audit.json");
    fs.writeFileSync(rom,f.rom);
    execFileSync(process.execPath,[path.join(project,"tools/recompiler.js"),rom,"128","--java-dir",dir,
        "--profile",path.join(project,"tools/profile-empty.json"),"--no-cartridge","--bios-visual",
        "--audit",audit,...(mode?["--typed-thumb-backward-bios-copy"]:[])],{stdio:"pipe"});
    fs.unlinkSync(rom);
    return {dir,row:JSON.parse(fs.readFileSync(audit)).typedThumbBackwardBiosCopy};
}
function replay(f,dir,reject){
    fs.writeFileSync(path.join(dir,"Verify.java"),`
package com.gba2apk.game;
public final class Verify {
  public static void main(String[] args) {
    if(!Program.NO_CARTRIDGE)throw new AssertionError("cart");
    Game g=new Game(new byte[0]);
    int d=${f.dest},owner=${f.ownerDest}; int[] bytes={${f.data.join(",")}}, payload={${f.payload.join(",")}};
    for(int i=-1;i<=bytes.length;i++)g.wb(d+i,0x6d);
    boolean refused=false;
    try {g.stepFrame(700000);} catch(IllegalStateException e) {
      if(!e.getMessage().contains("lectura de cartucho no traducida"))throw e;
      refused=true;
    }
    if(refused!=${reject})throw new AssertionError("miss policy");
    if(g.rb(d-1)!=0x6d||g.rb(d+bytes.length)!=0x6d)throw new AssertionError("copy canary");
    if(!refused){
      if(g.R[15]!=${B+f.terminal})throw new AssertionError("return");
      for(int i=0;i<bytes.length;i++)if(g.rb(d+i)!=bytes[i])throw new AssertionError("copy "+i);
      for(int i=0;i<(${f.fast}?32:payload.length);i++)if(g.rb(owner+i)!=payload[i%payload.length])
        throw new AssertionError("original BIOS owner lane "+i);
    }
  }
}`);
    const classes=path.join(dir,"classes");
    execFileSync(java,["-Xmx360m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...files(dir),...files(path.join(project,"java/src/com/gba2apk/game"))],{stdio:"pipe"});
    execFileSync(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.Verify"],{stdio:"pipe"});
}
const read=(r,name)=>fs.readFileSync(path.join(r.dir,name),"utf8");
const blockSource=r=>files(r.dir).filter(x=>/JavaBlock\d+\.java$/.test(x)).map(f=>fs.readFileSync(f,"utf8")).join("\n");
try{
    const jvm=process.argv.includes("--jvm");
    for(const second of [false,true])for(const n of [4,8,12,16]){
        const f=fixture(second,n),candidate=compile(f,true),before=compile(f,false);
        assert.deepEqual(candidate.row,{status:"guarded-backward-byte-copy",entry:B+f.leaf+1,source:B+f.source,
            destination:f.dest,bytes:n,sites:n,owner:B+f.svc,admission:false},JSON.stringify({second,n,...candidate.row}));
        assert.equal(before.row,undefined);
        assert.notEqual(blockSource(before),blockSource(candidate));
        assert.equal((blockSource(candidate).match(/g\.readProvedCartByte\(/g)||[]).length,n);
        for(const name of ["Program.java","NativeBiosVisual.java"])assert.equal(read(candidate,name),read(before,name));
        if(jvm)replay(f,candidate.dir,false);
        if(jvm&&!second&&n===4)replay(f,before.dir,true);
    }
    for(const variant of ["no-owner","different-owner","source-code","alternate-leaf","lane-order","wrong-return","wider-owner"]){
        const f=fixture(false,variant==="wider-owner"?8:4,variant),candidate=compile(f,true),before=compile(f,false);
        assert.equal(candidate.row?.status,"indeterminate",variant);
        assert.equal(blockSource(candidate),blockSource(before),variant);
    }
    console.log("PASS backward copy with independently emitted BIOS owner: eight stock layouts, seven refusals");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
