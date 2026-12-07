"use strict";
const assert=require("node:assert/strict");
const {inspect}=require("../thumb-counted-install-audit");
const B=0x08000000;
function fixture(p,width,[s,d,n,t],reverse){
    const rom=Buffer.alloc(0x660),src=0x520+(p&60), dst=reverse?0x02001100:0x03001100;
    const pool=((p+36)&~3),load={1:0x7800,2:0x8800,4:0x6800}[width],store=load-0x800;
    const lit=(at,slot,r)=>0x4800+(r<<8)+((slot-((at+4)&~3))>>2);
    const sr=0x3000+(s<<8)+width,dr=0x3000+(d<<8)+width;
    [lit(p,pool,reverse?d:s),lit(p+2,pool+4,reverse?s:d),
     0x2005+(n<<8),load+(s<<3)+t,store+(d<<3)+t,
     reverse?dr:sr,reverse?sr:dr,0x3801+(n<<8),0xd1f9,0x4770]
     .forEach((x,i)=>rom.writeUInt16LE(x,p+2*i));
    rom.writeUInt32LE(reverse?dst:B+src,pool);
    rom.writeUInt32LE(reverse?B+src:dst,pool+4);
    return {rom,p,pool,src,dst,entry:B+p+1};
}
for(const [p,regs,rev] of [[0xc0,[0,1,2,3],false],[0x1e2,[7,4,6,2],true]])
for(const width of [1,2,4]){
    const {rom,entry,src,dst}=fixture(p,width,regs,rev);
    assert.deepEqual(inspect(rom,entry),{entry,source:B+src,destination:dst,bytes:5*width,width,iterations:5,
        firstStore:B+p+8,exit:B+p+18,admission:false});
}
const f=fixture(0x180,4,[0,1,2,3],false);
for(const mutate of [
    b=>b.writeUInt16LE(0x2200,f.p+4), // zero iterations: actually underflows
    b=>b.writeUInt16LE(0xd1fa,f.p+16), // backedge misses the load
    b=>b.writeUInt16LE(0x3002,f.p+10), // wrong address stride
    b=>b.writeUInt16LE(0x6800,f.p+6), // data aliases source
    b=>b.writeUInt16LE(0x600c,f.p+8), // wrong store value
    b=>b.writeUInt32LE(B+f.pool,f.pool), // source overlaps literal pool
    b=>b.writeUInt32LE(B+f.p,f.pool), // source overlaps loop body
    b=>b.writeUInt32LE(B+f.src+1,f.pool), // misaligned
    b=>b.writeUInt32LE(0x03007ff8,f.pool+4), // crosses IRQ slot
    b=>b.writeUInt32LE(0x0203fff4,f.pool+4), // crosses physical WRAM
    b=>b.writeUInt16LE(0x4687,f.p+18), // unknown exit (not BX LR)
]) {
    const rom=Buffer.from(f.rom); mutate(rom); assert.equal(inspect(rom,f.entry),null);
}
assert.equal(inspect(f.rom,f.entry+2),null); // alternate entry cannot borrow initialization
assert.equal(inspect(f.rom,f.entry-1),null);
assert.equal(inspect(f.rom.subarray(0,f.src+19),f.entry),null);
if(process.argv.includes("--jvm")){
    const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
    const {execFileSync}=require("node:child_process");
    const project=path.resolve(__dirname,"../..");
    const top=fs.mkdtempSync(path.join(os.tmpdir(),"thumb-counted-audit-"));
    const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
    const files=dir=>fs.readdirSync(dir).filter(f=>f.endsWith(".java")).map(f=>path.join(dir,f));
    function live(width,detached){
        const p=0x1e2,f=fixture(p,width,[7,4,6,2],true);
        const proof=inspect(f.rom,f.entry);
        assert.ok(proof);
        f.rom.writeUInt32LE(0xea00002e,0);
        f.rom[0xb2]=0x96;
        [0xe59f7008,0xe1a0e00f,0xe12fff17,0xeafffffe,B+p+1]
            .forEach((op,i)=>f.rom.writeUInt32LE(op>>>0,0xc0+4*i));
        const payload=Array.from({length:proof.bytes},(_,i)=>(0x83+29*i)&255);
        f.rom.set(payload,f.src);
        const dir=fs.mkdtempSync(path.join(top,"run-")),cart=path.join(dir,"fixture.gba");
        fs.writeFileSync(cart,f.rom);
        execFileSync(process.execPath,[path.join(project,"tools/recompiler.js"),cart,"128",
            "--java-dir",dir,"--profile",path.join(project,"tools/profile-empty.json"),
            ...(detached?["--no-cartridge"]:[])],{cwd:dir,stdio:"pipe"});
        if(detached)fs.unlinkSync(cart);
        fs.writeFileSync(path.join(dir,"Check.java"),`
package com.gba2apk.game;
final class Check {
    public static void main(String[] args) throws Exception {
        if (Program.NO_CARTRIDGE!=${detached}) throw new AssertionError("wrong mode");
        byte[] cart = ${detached?"new byte[0]":"java.nio.file.Files.readAllBytes(java.nio.file.Paths.get(args[0]))"};
        Game g=new Game(cart);
        int dst=${f.dst}, bytes=${proof.bytes};
        for(int i=-1;i<=bytes;i++)g.wb(dst+i,0x6d);
        boolean denied=false;
        try { g.stepFrame(700000); }
        catch(IllegalStateException e) {
            if(!${detached}||!e.getMessage().contains("lectura de cartucho no traducida"))throw e;
            denied=true;
        }
        if(denied!=${detached})throw new AssertionError("unexpected read policy");
        int[] expected={${payload.join(",")}};
        int copied=0;
        while(copied<bytes&&(g.rb(dst+copied)&255)==expected[copied])copied++;
        if(denied&&(copied>=bytes||copied%${width}!=0))throw new AssertionError("unexpected partial copy "+copied);
        if(!denied&&copied!=bytes)throw new AssertionError("incomplete copy "+copied);
        for(int i=copied;i<bytes;i++)
            if((g.rb(dst+i)&255)!=0x6d)throw new AssertionError("write past original prefix "+i);
        if(denied)System.out.println("width=${width} detached prefix="+copied+"/"+bytes);
        if((g.rb(dst-1)&255)!=0x6d||(g.rb(dst+bytes)&255)!=0x6d)throw new AssertionError("guards");
        if(!denied&&(g.R[6]!=0||g.R[4]!=dst+bytes||g.R[7]!=${B+f.src}+bytes||g.R[15]!=${B+0xcc}))
            throw new AssertionError("original loop/exit");
    }
}`);
        const classes=path.join(dir,"classes");
        execFileSync(java,["-Xmx360m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
          "-source","8","-target","8","-d",classes,...files(dir),...files(path.join(project,"java/src/com/gba2apk/game"))],{stdio:"pipe"});
        process.stdout.write(execFileSync(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.Check",cart],{stdio:"pipe"}));
    }
    try {
        for(const width of [1,2,4]){live(width,false);live(width,true);}
        console.log("Stock AOT JVM: exact cartridge-backed copy bytes, registers and guards; no-ROM reports unmaterialized continuation; only original prefix may be written.");
    } finally {fs.rmSync(top,{recursive:true,force:true});}
}
console.log("Thumb counted CPU copy diagnostic: six relocated/register-varied copies, fourteen refusals");
