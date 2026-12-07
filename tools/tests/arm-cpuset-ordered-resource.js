"use strict";
const assert=require("node:assert/strict"), fs=require("node:fs"), os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."), tmp=fs.mkdtempSync(path.join(os.tmpdir(),"arm-crt-startup-"));
const flag="--typed-crt";
function run(bin,args,ok=true){
    const r=spawnSync(bin,args,{cwd:root,encoding:"utf8"});
    if(r.error)throw r.error;
    assert.equal(r.status,ok?0:1,r.stdout+r.stderr);
    return r.stdout+r.stderr;
}
function fixture(base,order,immediate,bad){
    const b=Buffer.alloc(0x1000),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const entry=base+0xc0,source=base+0x400;
    w(0,0xea000000+((entry-8)>>2));
    order.forEach((r,i)=>{
        const p=entry+4*i,lit=entry+0x28+4*r;
        w(p,bad==="duplicate"&&r===2?0xe3a00022:
            bad==="predicate"&&r===2?0x13a02022:immediate&&r===2?0xe3a02022:
            0xe59f0000+(r<<12)+lit-p-8);
        w(lit,[0x08000000+source,0x02000080,34][r]);
    });
    w(entry+12,0xef0b0000);w(entry+16,0xeafffffe);
    for(let i=0;i<3;i++)w(source+12*i+8,i);
    [0x02001000,0x02002000,0x03001000,0x03002000].forEach((v,i)=>{
        const p=base+0x200+i*0x10;
        h(p,0x4800);h(p+2,bad==="getter"&&i===3?0x46c0:0x4770);w(p+4,v);
        w(source+36+i*4+(i>>1)*8,0x08000001+p);
    });
    if(bad==="pool-overlap"){
        // An otherwise valid source owns its own zero word. Reuse that
        // word as a prefix literal and put the actual producers afterward.
        order.forEach((r,i)=>{
            const p=entry+4*i+4,lit=entry+0x28+4*r;
            w(p,0xe59f0000+(r<<12)+lit-p-8);
        });
        w(entry,0xe59f3000+source-entry-8);
        w(entry+16,0xef0b0000);w(entry+20,0xeafffffe);
    }
    return b;
}
const witness=`
package com.gba2apk.game;
final class ArmCrtStartupStagingProbe {
    static void eq(int got,int expected){if(got!=expected)throw new AssertionError(
        Integer.toHexString(got)+" != "+Integer.toHexString(expected));}
    public static void main(String[] args){
        boolean accepted=args[0].equals("typed");
        if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge still enabled");
        Game g=new Game(new byte[0]);
        int dst=0x02000080, bytes=68;
        for(int i=-2;i<=bytes;i+=2)g.wh(dst+i,0x6bad);
        try{
            g.stepFrame(700000);
            if(!accepted)throw new AssertionError("untyped transfer unexpectedly ran");
        }catch(IllegalStateException e){
            if(accepted||!e.getMessage().startsWith("lectura de cartucho no traducida: 0x8000400 "))throw e;
        }
        int base=Integer.parseInt(args[1]);
        int[] typed={0,0,0,0,0,1,0,0,2,base+0x08000201,base+0x08000211,0,0,base+0x08000221,base+0x08000231,0,0};
        for(int i=0;i<bytes;i+=2)
            eq(g.rh(dst+i),accepted?(typed[i/4]>>>(8*(i&3)))&65535:0x6bad);
        eq(g.rh(dst-2),0x6bad);eq(g.rh(dst+bytes),0x6bad);
        // Neither a validated transfer nor an opaque one opens raw cartridge reads.
        try{g.rh(0x08000444);throw new AssertionError("raw cartridge read opened");}
        catch(IllegalStateException e){if(!e.getMessage().startsWith("lectura de cartucho no traducida: 0x8000444 "))throw e;}
    }
}`;
try{
    const cwdJava=path.join(tmp,"probe.java");fs.writeFileSync(cwdJava,witness);
    const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
    const {initializeRanges}=require("../crt-resource-audit");
    const variants=[[0,[2,0,1],true],[0x80,[1,2,0],false],[0x140,[2,1,0],true]];
    for(const [base,order,immediate] of variants) {
        const [p]=initializeRanges(fixture(base,order,immediate));
        assert.equal(p.site,0x080000cc+base);
        assert.equal(p.src,0x08000400+base);
        assert.equal(p.ctrl,34);
        for(const bad of ["duplicate","predicate","pool-overlap","getter"])
            assert.deepEqual(initializeRanges(fixture(base,order,immediate,bad)),[]);
    }
    if(process.argv.includes("--jvm"))for(const [scenario,base,order,immediate,bad,accepted] of [
        ...variants.map(([b,o,i],n)=>["typed-"+n,b,o,i,null,true]),
        ["malformed",0,[2,1,0],true,"getter",false]
    ]){
        const input=path.join(tmp,scenario+".gba"),flags=[flag];
        fs.writeFileSync(input,fixture(base,order,immediate,bad));
        const out=path.join(tmp,scenario),gen=path.join(out,"generated"),classes=path.join(out,"classes");
        fs.mkdirSync(out);fs.mkdirSync(classes);
        const audit=path.join(out,"audit.json");
        run(process.execPath,["tools/recompiler.js",input,"512","--profile","tools/profile-empty.json",
            "--no-cartridge","--java-dir",gen,"--audit",audit,...flags]);
        const report=JSON.parse(fs.readFileSync(audit,"utf8")).coverage.typedModels.startupAndMemory;
        assert.equal(report.typedCrtGroups,0);
        assert.equal(report.earlyMemoryRangeTables,Number(accepted));
        assert.equal(fs.existsSync(path.join(gen,"NativeCrtData.java")),accepted);
        const genSrc=fs.readdirSync(gen).filter(s=>s.endsWith(".java")).map(s=>path.join(gen,s));
        const runtime="java/src/com/gba2apk/game";
        const src=fs.readdirSync(runtime).filter(s=>s.endsWith(".java")).map(s=>path.join(runtime,s));
        run(java,["-Xmx260m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
            "-source","8","-target","8","-d",classes,...genSrc,...src,cwdJava]);
        run(java,["-Xmx128m","-cp",classes,"com.gba2apk.game.ArmCrtStartupStagingProbe",accepted?"typed":"bad",String(base)]);
    }
    console.log("ARM CpuSet data owners: three relocated register orders, twelve static refusals, no executable admission");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
