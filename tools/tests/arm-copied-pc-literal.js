"use strict";
// Pure synthetic cartridge, independently placed in IWRAM and EWRAM.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const {classify}=require("../cpuset-bank-audit");
const {proveArmStartupBanks}=require("../crt-resource-audit");
const ROOT=path.join(__dirname,"../.."), OUT=0x020000f0, ROM=0x08000000;

function fixture({dest,source,wide,cond=0,target=dest+12}){
    const rom=Buffer.alloc(0x280),w=(p,v)=>rom.writeUInt32LE(v>>>0,p);
    const [port,sad,dad,cnt,entry,result]=[0x040000d4,ROM+source,dest,
        wide?0x84000006:0x8000000c,dest,OUT];
    w(0,0xea00002e);
    // DMA3 immediate installer with the original STMIA, BL-via-BX and return.
    [0xe59f3058,0xe59f0058,0xe59f1058,0xe59f2058,0xe8a30007,0xe59f5054,
        0xe1a0e00f,0xe12fff15,0xe59f604c,0xe5860000,0xeafffffe].forEach((v,i)=>w(0xc0+4*i,v));
    [port,sad,dad,cnt,entry,result].forEach((v,i)=>w(0x120+4*i,v));
    [(cond<<28)|0x059ff00c,0xe3a00011,0xe12fff1e,0xe3a00022,0xe12fff1e,target].forEach((v,i)=>w(source+4*i,v));
    return rom;
}

for(const config of [{dest:0x03000100,source:0x150,wide:false},{dest:0x02004100,source:0x1c0,wide:true}]){
    const {dest,source}=config, rom=fixture(config), exact=proveArmStartupBanks(rom);
    assert.equal(exact.length,1);
    assert.deepEqual(exact[0].instructions.map(i=>[i.offset,i.thumb]).sort((a,b)=>a[0]-b[0]),[[0,false],[4,false],[8,false],[12,false],[16,false]]);
    assert.deepEqual(exact[0].literals,[20]);
    assert.deepEqual(exact[0].values,[dest+12]);
    assert.deepEqual(exact[0].guardedCalls,[{offset:0,literalOffset:20,target:dest+12,condition:0}]);
    assert.deepEqual(exact[0].externalTargets,[]);
    const al=proveArmStartupBanks(fixture({...config,cond:14}));
    assert.equal(al.length,1);
    assert.deepEqual(al[0].instructions.map(i=>i.offset),[0,12,16]);
    assert.deepEqual(al[0].guardedCalls,[{offset:0,literalOffset:20,target:dest+12}]);
    const external=proveArmStartupBanks(fixture({...config,cond:14,target:ROM+0x240}));
    assert.equal(external.length,1);
    assert.deepEqual(external[0].externalTargets,[ROM+0x240]);
    for(const target of [dest-4,dest+13,dest+14,dest+20,dest+24,ROM+0x240]){
        assert.deepEqual(proveArmStartupBanks(fixture({...config,target})),[],"invalid conditional target "+target.toString(16));
    }
    // Even if the literal is itself typed, no ARM edge may execute its bytes.
    const overlap=fixture(config);
    overlap.writeUInt32LE(0xeaffffff,source+16); // B to source+20, the literal word.
    const report=classify(overlap,{dest,source:ROM+source,bytes:24,entryPoints:[dest]},true);
    assert.ok(report.findings.length>0, JSON.stringify(report));
    assert.deepEqual(proveArmStartupBanks(overlap),[]);
    if(process.argv.includes("--jvm"))checkJvm(rom,dest);
}
console.log("Copied ARM literal-PC: both conditions and both placements, unconditional parity, static refusals");

function checkJvm(rom,dest){
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-arm-copied-pc-"));
    try{
        const src=path.join(dir,"game.gba"), gen=path.join(dir,"generated"), classes=path.join(dir,"classes"), driver=path.join(dir,"Check.java");
        fs.mkdirSync(gen);fs.mkdirSync(classes);fs.writeFileSync(src,rom);
        execFileSync(process.execPath,[path.join(ROOT,"tools/recompiler.js"),src,"1000","--java-dir",gen,
            "--profile",path.join(ROOT,"tools/profile-empty.json"),"--no-cartridge","--typed-crt"],{cwd:dir,stdio:"pipe"});
        fs.unlinkSync(src);
        fs.writeFileSync(driver,`
package com.gba2apk.game;
final class Check {
    static final int D=${dest}, OUTPUT=${OUT};
    static void execute(Game g,boolean z,int result) {
        g.CPSR=0x1f|(z?Game.Z:0); g.R[15]=D; g.R[14]=0x080000e0;
        int branch=D+(z?12:4);
        if(Program.run(g,D)==0||g.R[15]!=branch||(g.CPSR&Game.CPSR_T)!=0)
            throw new AssertionError("predicate or instruction-set mismatch");
        if(Program.run(g,branch)==0||Program.run(g,branch+4)==0||g.R[0]!=result||g.R[15]!=g.R[14])
            throw new AssertionError("wrong result/return");
    }
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE) throw new AssertionError("not a detached build");
        Game g=new Game(new byte[0]);
        g.stepFrame(700000);
        if(g.rw(OUTPUT)!=0x11||g.rw(D+20)!=D+12)throw new AssertionError("test guest did not DMA and dispatch");
        execute(g,false,0x11);execute(g,true,0x22);
        g.ww(D+20,D+4);   // mutate only data, not either translated code path
        execute(g,false,0x11);
        g.CPSR=0x1f|Game.Z;g.R[15]=D;
        try { Program.run(g,D); }
        catch(IllegalStateException ex) {
            if(!ex.getMessage().contains("destino de llamada RAM no comprobado")||g.R[15]!=D)
                throw ex;
            System.out.println("PASS detached DMA, EQ taken/untaken, mutable word checked only when taken");
            return;
        }
        throw new AssertionError("modified taken target was accepted");
    }
}
`);
        const inputs=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
        execFileSync("java",["-Xmx380m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
            "-source","8","-target","8","-d",classes,...inputs(gen),...inputs(path.join(ROOT,"java/src/com/gba2apk/game")),driver],{stdio:"inherit"});
        execFileSync("java",["-Xmx96m","-cp",classes,"com.gba2apk.game.Check"],{stdio:"inherit"});
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
