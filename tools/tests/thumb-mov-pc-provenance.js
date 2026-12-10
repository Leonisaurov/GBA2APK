"use strict";
// Original Thumb PC reads followed by ordinary arithmetic and a dynamic jump.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const {linearRegister}=require("../thumb-provenance");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-thumb-mov-pc-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
const srcs=dir=>fs.readdirSync(dir).filter(n=>n.endsWith(".java")).map(n=>path.join(dir,n));
const run=(ex,a)=>execFileSync(ex,a,{timeout:90000,maxBuffer:4<<20,encoding:"utf8"});
const base=0x08000000;
function check(phase,kind){
    const dir=path.join(tmp,kind+phase),rom=Buffer.alloc(0x400,0xff);
    fs.mkdirSync(dir);
    const start=0xc0+phase*0x40,entry=start+0x40+phase*2,jump=entry+6;
    const arm=kind==="bx-arm",mov=kind==="mov",bad=kind==="overwrite";
    const delta=arm?12-phase*2:kind==="bx-thumb"?13:12;
    const value=base+entry+4+delta,target=(value&~1)-base;
    const reg=phase?2:0;
    const word=(p,v)=>rom.writeUInt32LE(v>>>0,p),half=(p,v)=>rom.writeUInt16LE(v,p);
    word(0,0xea000000|((start-8)>>2));rom[0xb2]=0x96;
    word(start,0xe59f1000);word(start+4,0xe12fff11);word(start+8,base+entry+1);
    half(entry,0x4678|reg);                        // MOV Rd,PC, reads entry+4
    half(entry+2,0x3000|(reg<<8)|delta);           // ADDS Rd,#delta
    half(entry+4,bad?0x6818|reg:0x46c0);          // Unknown value overwrites Rd, or NOP
    half(jump,(mov?0x4687:0x4700)|(reg<<3));      // MOV PC,Rd or BX Rd
    half(jump+2,0x23eb);                          // not a fall-through!
    if(arm){word(target,0xe3a03053);word(target+4,0xe12fff14);}
    else {half(target,0x2353);half(target+2,0x4720);}
    const proof=linearRegister(rom,entry,jump,reg);
    if(bad)assert.equal(proof,null);
    else assert.deepEqual(proof,{value,pools:[],usesHighMove:true});
    const cart=path.join(dir,"program.gba"),gen=path.join(dir,"gen"),audit=path.join(dir,"audit.json");
    fs.writeFileSync(cart,rom);
    run(process.execPath,[path.join(root,"tools/recompiler.js"),cart,"32","--java-dir",gen,
        "--no-cartridge","--profile",path.join(root,"tools/profile-empty.json"),"--audit",audit]);
    const report=JSON.parse(fs.readFileSync(audit,"utf8"));
    const from=report.computedThumbTargets?.examples.find(x=>x.site===base+jump);
    if(bad){assert.equal(from,undefined);return;}
    const key=base+entry+1,targetKey=base+target+Number(!arm);
    assert.deepEqual(from,{site:base+jump,target:targetKey,kind:mov?"mov-pc":"bx",
        source:"high-register-constant-slice",otherIncomingEdgesProvenAbsent:false});
    assert(report.coverage.indirectTransfers.byFamily[mov?"thumb.mov-pc-register":"thumb.bx-register"].emittedSites>=1);
    fs.unlinkSync(cart);
    const out=path.join(dir,"classes"),probe=path.join(dir,"ThumbMovPcProbe.java");
    fs.mkdirSync(out);
    fs.writeFileSync(probe,`
package com.gba2apk.game;
final class ThumbMovPcProbe {
    static void eq(int a,int b,String what){
        if(a!=b)throw new AssertionError(what+": "+Integer.toHexString(a)+" != "+Integer.toHexString(b));
    }
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected no ROM");
        Game g=new Game(new byte[0]);
        g.CPSR=0x3f; g.R[15]=${key}&~1; g.R[3]=0xa5; g.R[4]=0x02004000;
        if(Program.run(g,${key})==0)throw new AssertionError("missing producer");
        eq(g.R[${reg}],${value},"architectural PC and arithmetic");
        eq(g.R[15],${targetKey}&~1,"dynamic transfer destination");
        eq(g.CPSR&32,${arm?0:32},"mode selection");
        eq(g.R[3],0xa5,"poison never executed");
        if(Program.run(g,${targetKey})==0)throw new AssertionError("missing destination");
        eq(g.R[3],0x53,"destination executed");
    }
}`);
    run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",out,...srcs(gen),...srcs(path.join(root,"java/src/com/gba2apk/game")),probe]);
    run(java,["-Xmx150m","-cp",out,"com.gba2apk.game.ThumbMovPcProbe"]);
}
try{
    for(const phase of [0,1])for(const kind of ["mov","bx-thumb","bx-arm","overwrite"])check(phase,kind);
    console.log("PASS Thumb MOV Rd,PC provenance: six detached JVM paths and two overwritten-value refusals across both halfword phases");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
