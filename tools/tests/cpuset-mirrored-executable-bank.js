"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const {discoverArmStartupBanks,proveArmStartupBanks}=require("../crt-resource-audit");
const project=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-cpuset-alias-"));
function fixture(thumb,kind){
    const rom=Buffer.alloc(0x500);
    const h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v>>>0,p);
    const code=0x280+kind*0x30+Number(thumb)*0x10,source=0x08000000+code;
    const rawSource=source+(kind===0?0x02000000:0x04000000);
    // Both kinds of WRAM; exercise high mirrors as well as the first repeat.
    const dest=thumb?0x02001234:0x03005678,rawDest=dest+(thumb?0x7c0000:0x478000)+kind*(thumb?0x40000:0x8000);
    const control=kind===0?16:kind===1?0x04000008:8,service=kind===2?12:11;
    const at=thumb?0x140+kind*0x10:0xc0+kind*0x10, pool=0x200+kind*0x18;
    const al=(p,r,q,v)=>{w(p,0xe59f0000|(r<<12)|(q-p-8));w(q,v);};
    const tl=(p,r,q,v)=>{h(p,0x4800|(r<<8)|((q-((p+4)&~3))/4));w(q,v);};
    const want=41+kind+Number(thumb)*8;
    if(thumb){
        w(0,0xea00002e);al(0xc0,7,0xd0,0x08000001+at);w(0xc4,0xe12fff17);
        tl(at,0,pool,rawSource);tl(at+2,1,pool+4,rawDest);tl(at+4,2,pool+8,control);
        h(at+6,0xdf00|service);tl(at+8,5,pool+12,dest+1);
        h(at+10,0xf000);h(at+12,0xf803);  // BL at+20
        tl(at+14,6,pool+16,0x020000f0);h(at+16,0x6030);h(at+18,0xe7fe);h(at+20,0x4728);
        h(code,0x2000|want);h(code+2,0x4770);
    }else{
        w(0,0xea000000|((at-8)>>2));
        al(at,0,pool,rawSource);al(at+4,1,pool+4,rawDest);al(at+8,2,pool+8,control);
        w(at+12,0xef000000|(service<<16));al(at+16,5,pool+12,dest);
        w(at+20,0xe1a0e00f);w(at+24,0xe12fff15);
        al(at+28,6,pool+16,0x020000f0);w(at+32,0xe5860000);w(at+36,0xeafffffe);
        w(code,0xe3a00000|want);w(code+4,0xe12fff1e);
    }
    return {rom,source,rawSource,dest,rawDest,control,pool,site:0x08000000+at+(thumb?6:12),want};
}
function run(bin,args){execFileSync(bin,args,{cwd:project,stdio:"pipe"});}
function jvm(f,label){
    const dir=path.join(tmp,label),gen=path.join(dir,"java"),classes=path.join(dir,"classes"),
        cart=path.join(dir,"test.gba"),driver=path.join(dir,"Check.java");
    fs.mkdirSync(dir);fs.mkdirSync(classes);fs.writeFileSync(cart,f.rom);
    run(process.execPath,["tools/recompiler.js",cart,"512","--profile","tools/profile-empty.json",
        "--no-cartridge","--typed-crt","--java-dir",gen]);
    fs.unlinkSync(cart);
    fs.writeFileSync(driver,`package com.gba2apk.game;
final class Check {
 public static void main(String[] args){
    final int dst=${f.dest},raw=${f.rawDest},src=${f.rawSource};
    Game g=new Game(new byte[0]);
    if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
    g.R[0]=${f.source};g.R[1]=raw;g.R[2]=${f.control};
    if(NativeCrtData.armBank0(g))throw new AssertionError("wrong source alias admitted");
    g.R[0]=src;g.R[1]=dst;
    if(NativeCrtData.armBank0(g))throw new AssertionError("wrong destination alias admitted");
    g.ww(dst-4,123);g.ww(dst+32,456);
    g.stepFrame(400000);
    g.requireStartupCode(dst,${label.startsWith("thumb")?4:8});
    if(g.rw(0x020000f0)!=${f.want}||g.rw(dst-4)!=123||g.rw(dst+32)!=456||
        g.R[1]!=raw||g.R[2]!=${f.control})throw new AssertionError("BIOS copy or leaf changed");
    try{g.rh(src);throw new AssertionError("raw ROM read opened");}
    catch(IllegalStateException ex){if(!ex.getMessage().contains("lectura de cartucho no traducida"))throw ex;}
 }
}`);
    const jav=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
    const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
    run(jav,["-Xmx300m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "--release","8","-d",classes,...sources(gen),...sources("java/src/com/gba2apk/game"),driver]);
    run(jav,["-Xmx96m","-cp",classes,"com.gba2apk.game.Check"]);
}
try{
    for(const thumb of [false,true])for(const kind of [0,1,2]){
        const f=fixture(thumb,kind),label=(thumb?"thumb":"arm")+"-"+kind;
        const [p,...rest]=proveArmStartupBanks(f.rom);
        assert.ok(p,label);assert.equal(rest.length,0);
        assert.deepEqual([p.source,p.cpuSource,p.dest,p.cpuDest,p.control,p.site,p.bytes],
            [f.source,f.rawSource,f.dest,f.rawDest,f.control,f.site,32]);
        assert.deepEqual(p.entryPoints,[f.dest+Number(thumb)]);
        const canonical=Buffer.from(f.rom);canonical.writeUInt32LE(f.source,f.pool);canonical.writeUInt32LE(f.dest,f.pool+4);
        const {cpuSource,cpuDest,...proof}=p;
        assert.deepEqual(proveArmStartupBanks(canonical),[proof],label);
        const denied=[
            [0x0d000280,f.rawDest,f.control],   // EEPROM window
            [0x0e000280,f.rawDest,f.control],   // SRAM window
            [f.rawSource+2,f.rawDest,f.control],// alignment
            [f.rawSource,f.rawDest+2,f.control],
            [f.rawSource,f.rawDest,f.control|0x01000000], // fill, not copy
        ];
        if(kind===2)denied.push([f.rawSource,f.rawDest,7]); // CpuFastSet round-up
        for(const [src,dst,ctrl] of denied){
            const bad=Buffer.from(f.rom);[src,dst,ctrl].forEach((v,i)=>bad.writeUInt32LE(v,f.pool+i*4));
            assert.deepEqual(discoverArmStartupBanks(bad),[],label);
        }
        // Keep otherwise-valid canonical exports for the denied spans.
        // Merely removing the root would also cause these to fail discovery.
        for(const [raw,canonical] of [
            [0x02080000-16,0x02040000-16], // physical EWRAM wrap
            [0x03010000-32,0x03008000-32], // ends at boundary but overwrites IRQ slot
        ]){
            const bad=Buffer.from(f.rom);
            bad.writeUInt32LE(raw,f.pool+4);
            bad.writeUInt32LE(canonical+Number(thumb),f.pool+12);
            assert.deepEqual(discoverArmStartupBanks(bad),[],label);
        }
        if(process.argv.includes("--jvm"))jvm(f,label);
    }
    console.log("BIOS executable copies: six ARM/Thumb × CpuSet16/CpuSet32/CpuFastSet mirror cases and 44 denials");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
