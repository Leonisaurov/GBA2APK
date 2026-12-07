"use strict";
// Independent encoded boot layouts: backwards literals, an observable
// startup prefix, three memory classes, and literal-free Thumb getters.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync,spawnSync}=require("node:child_process");
const {readDetachedDispatch,compareDetachedDispatch}=require("../check-detached-dispatch-delta.js");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-arm-cpuset-holdout-"));
const root=path.resolve(__dirname,"../.."),runtime=path.join(root,"java/src/com/gba2apk/game");
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const ROM=0x08000000,DST=0x02000200,MARK=0x02000180,N=96;
const sources=d=>fs.readdirSync(d).filter(f=>f.endsWith(".java")).map(f=>path.join(d,f));
function fixture(entry,table,malformed=false){
    const rom=Buffer.alloc(0xd00),w=(p,v)=>rom.writeUInt32LE(v>>>0,p),h=(p,v)=>rom.writeUInt16LE(v,p);
    const branch=(p,t)=>w(p,0xea000000|((t-p-8)>>2&0xffffff));
    const ldr=(at,r,p,value)=>{
        const d=p-at-8;
        w(at,(d<0?0xe51f0000:0xe59f0000)|(r<<12)|Math.abs(d));w(p,value);
    };
    branch(0,entry);rom[0xb2]=0x96;
    ldr(entry,8,entry-0x18,MARK);w(entry+4,0xe3a0906b);w(entry+8,0xe5889000);
    // Vary placement, instruction order and transfer width independently.
    const half=entry===0x200;
    ldr(entry+12,half?1:2,entry-0x0c,half?DST:0x04000018);
    ldr(entry+16,0,entry+0xa0,ROM+table);
    if(half)w(entry+20,0xe3a02030);
    else ldr(entry+20,1,entry-0x04,DST);
    w(entry+24,0xef0b0000);branch(entry+28,entry+0x60);
    w(entry+0x60,0xe3a0704d);branch(entry+0x64,entry+0x64);
    for(let j=0;j<4;j++)w(table+12*j+8,j);
    const ends=[0x02000000,0x02040000,0x03002000,0x03003000,0x05000100,malformed?0x05000100:0x05000200];
    ends.forEach((v,i)=>{
        const p=0x700+16*i+2*Number(!half);
        if(i<2){h(p,0x2080|i);h(p+2,18<<6);h(p+4,0x4770);}
        else{h(p,0x4800+Number(!half));h(p+2,0x4770);w(((p+4)&~3)+4*Number(!half),v);}
        w(table+48+(i>>1)*16+(i&1)*4,ROM+p+1);
    });
    const expected=Array.from(rom.subarray(table,table+N));
    return {rom,expected,entry,table,malformed};
}
function run(f,mode){
    const dir=path.join(tmp,`${f.entry}-${f.malformed}-${mode}`),out=path.join(dir,"out");
    fs.mkdirSync(dir);const cart=path.join(dir,"fixture.gba"),audit=path.join(dir,"audit.json");
    fs.writeFileSync(cart,f.rom);
    execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),cart,"512","--no-cartridge","--profile",
        path.join(root,"tools/profile-empty.json"),"--java-dir",out,"--audit",audit,...(mode==="typed"?["--typed-crt"]:[])],{stdio:"pipe"});
    fs.unlinkSync(cart);
    const positive=mode==="typed"&&!f.malformed;
    const report=JSON.parse(fs.readFileSync(audit,"utf8"));
    assert.equal(report.coverage.typedModels.startupAndMemory.earlyMemoryRangeTables,Number(positive));
    const probe=path.join(dir,"Probe.java");
    fs.writeFileSync(probe,`
package com.gba2apk.game;
final class Probe{
    static final int DST=${DST},SRC=${ROM+f.table},MARK=${MARK},N=${N};
    static final int[] bytes={${f.expected.join(",")}};
    static void eq(int got,int expected){if(got!=expected)throw new AssertionError(got+" expected "+expected);}
    public static void main(String[] args){
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        for(int i=-1;i<=N;i++)g.wb(DST+i,0xa7);
        boolean positive=${positive};
        try{
            g.stepFrame(700000);
            if(!positive)throw new AssertionError("copy should refuse unmaterialized source");
        }catch(IllegalStateException e){
            if(positive||!e.getMessage().startsWith("lectura de cartucho no traducida: 0x"+Integer.toHexString(SRC)+" "))throw e;
        }
        eq(g.rw(MARK),0x6b);eq(g.R[7],positive?0x4d:0);
        for(int i=0;i<N;i++)eq(g.rb(DST+i),positive?bytes[i]:0xa7);
        eq(g.rb(DST-1),0xa7);eq(g.rb(DST+N),0xa7);
    }
}`);
    const classes=path.join(dir,"classes");
    const j=spawnSync(java,["-Xmx320m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...sources(out),...sources(runtime),probe],{encoding:"utf8"});
    assert.equal(j.status,0,j.stderr);
    const k=spawnSync(java,["-Xmx128m","-cp",classes,"com.gba2apk.game.Probe"],{encoding:"utf8"});
    assert.equal(k.status,0,k.stderr);
    return readDetachedDispatch(out,false,true,true);
}
try{
    for(const args of [[0x200,0x500,false],[0x340,0x580,false],[0x340,0x580,true]]){
        const f=fixture(...args),delta=compareDetachedDispatch(run(f,"default"),run(f,"typed"));
        assert.deepEqual(delta.added,[]);assert.deepEqual(delta.removed,[]);assert.deepEqual(delta.changedCycleCosts,[]);
        assert.equal(delta.changedBlockBodies.length,f.malformed?0:1);
        assert.deepEqual(delta.addedAncillaryJava,f.malformed?[]:["NativeCrtData.java"]);
        assert.deepEqual(delta.removedAncillaryJava,[]);
    }
    console.log("PASS six stock JVM boot runs; exact CpuSet halfword/word copies, default and malformed refusal, no changed dispatch keys or costs");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
