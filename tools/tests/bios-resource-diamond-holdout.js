"use strict";

// Synthetic held-out callers: two branch arms must preserve complete
// source/destination tuples. A bad resource on either arm denies both plans.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const visual=require("../bios-visual-lowering"),root=path.resolve(__dirname,"../..");
const ROM=0x08000000;

function make(offset,derived,bad){
    const rom=Buffer.alloc(0xa00+offset,0xff);
    const start=0x180+offset,s=0x400+offset,t=0x600+offset, pool=start+0x60;
    const h=(a,n)=>rom.writeUInt16LE(n,a),w=(a,n)=>rom.writeUInt32LE(n>>>0,a);
    const ldr=(a,r,p)=>h(a,0x4800|r<<8|(p-((a+4)&~3))>>2);
    const branch=(a,b)=>h(a,0xe000|((b-a-4)>>1&0x7ff));
    const left=start+4, right=left+(derived?10:6), merge=right+(derived?8:4);
    const a=0x06004000, b=0x06018004;
    w(0,0xea00002e);rom[0xb2]=0x96;
    w(0xc0,0xe59fc000);w(0xc4,0xe12fff1c);w(0xc8,ROM+start+1);
    h(start,0x2b00);
    h(start+2,0xd100|((right-start-6)>>1&255));
    for(const [base,cell] of [[left,pool],[right,pool+8]]){
        if(derived){
            ldr(base,4,cell);ldr(base+2,5,cell+4);
            h(base+4,0x0020); // LSLS r0,r4,#0
            h(base+6,0x0029); // LSLS r1,r5,#0
        }else{ldr(base,0,cell);ldr(base+2,1,cell+4);}
    }
    branch(right-2,merge);h(merge,0xdf12);branch(merge+2,merge+2);
    w(pool,ROM+s);w(pool+4,a);
    w(pool+8,ROM+(bad==="overlap"?pool-8:t));w(pool+12,bad==="cross-vram"?0x0601fffc:b);
    // Five decoded bytes: two literals, then a length-three copy at distance two.
    Buffer.from([0x10,5,0,0,0x20,0x11,0x53,0,1]).copy(rom,s);
    Buffer.from([0x10,5,0,0,0x20,0x32,0x74,0,bad==="bad-distance"?2:1]).copy(rom,t);
    if(bad==="overlap"){
        // A complete literal-only stream whose last two payload bytes are
        // also the other arm's literal pool. Decode succeeds; ownership fails.
        Buffer.from([0x10,5,0,0,0,0x29,0x43,0x96]).copy(rom,pool-8);
        assert.equal(visual.decodeLz77(rom,ROM+pool-8)?.end,pool+2);
    }
    return {rom,merge,s,t,a,b};
}
for(const [offset,derived] of [[0,false],[0x70,true]]){
    const f=make(offset,derived),rows=visual.directBranches(f.rom,f.merge,0x12)?.rows;
    assert.deepEqual(rows?.map(({plan:p})=>[p.source,p.sourceEnd,p.dest,p.destEnd,Boolean(p.vramMirror),p.data]),[
        [ROM+f.s,ROM+f.s+9,f.a,f.a+5,false,[0x11,0x53,0x11,0x53]],
        [ROM+f.t,ROM+f.t+9,f.b,f.b+5,true,[0x32,0x74,0x32,0x74]]
    ]);
    for(const variant of ["overlap","cross-vram","bad-distance"]){
        const n=make(offset,derived,variant);
        assert.deepEqual(visual.directBranches(n.rom,n.merge,0x12)?.rows,[],variant);
    }
    if(process.argv.includes("--jvm"))run(f);
}
console.log("BIOS resource tuples: both relocated producer idioms proved; six partial/ambiguous cases denied."+
    (process.argv.includes("--jvm")?" Detached stock Java paths and cross-tuple refusal verified.":""));

function run(f){
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"bios-resource-diamond-"));
    try{
        const rom=path.join(tmp,"synthetic.gba"),gen=path.join(tmp,"gen"),classes=path.join(tmp,"classes");
        fs.mkdirSync(gen);fs.mkdirSync(classes);fs.writeFileSync(rom,f.rom);
        execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),rom,"60","--java-dir",gen,
            "--profile",path.join(root,"tools/profile-empty.json"),"--no-cartridge","--bios-visual"],{cwd:tmp,stdio:"pipe"});
        fs.unlinkSync(rom);
        const driver=path.join(tmp,"Check.java");
        fs.writeFileSync(driver,`
package com.gba2apk.game;
final class Check {
    static void check(int arg,int dest,int source,int pix) {
        Game g=new Game(new byte[0]);
        g.wh(dest-2,0x5829);g.wh(dest,0x0102);g.wh(dest+2,0x0304);g.wh(dest+4,0x6571);
        g.R[3]=arg;
        g.stepFrame(700000);
        if(g.rh(dest-2)!=0x5829||g.rh(dest)!=pix||g.rh(dest+2)!=pix||g.rh(dest+4)!=0x6571||
                g.R[0]!=source+9||g.R[1]!=dest+5||g.R[3]!=0)throw new AssertionError("incorrect resource tuple effect");
        if(dest>=0x06018000&&(g.rh(dest-0x8000)!=pix||g.rh(dest-0x8000+4)!=0x6571))
            throw new AssertionError("incorrect physical VRAM mirror span");
    }
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("with ROM");
        check(0,${f.a},${ROM+f.s},0x5311);check(1,${f.b},${ROM+f.t},0x7432);
        Game g=new Game(new byte[0]);
        int dest=${f.b};g.wh(dest,0x1266);g.wh(dest+2,0x6792);
        g.R[0]=${ROM+f.s};g.R[1]=dest;g.CPSR|=Game.CPSR_T;
        try { NativeBiosVisual.veneer0(g); }
        catch(IllegalStateException e){
            if(!e.getMessage().contains("lectura de cartucho no traducida")||g.rh(dest)!=0x1266||g.rh(dest+2)!=0x6792||g.R[0]!=${ROM+f.s}||g.R[1]!=dest)
                throw new AssertionError("refusal changed the destination or tuple");
            return;
        }
        throw new AssertionError("mixed resource tuple unexpectedly lowered");
    }
}
`);
        const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
        const inputs=dir=>fs.readdirSync(dir).filter(n=>n.endsWith(".java")).map(n=>path.join(dir,n));
        execFileSync(java,["-Xmx380m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
            "-source","8","-target","8","-d",classes,...inputs(gen),...inputs(path.join(root,"java/src/com/gba2apk/game")),driver],{stdio:"inherit"});
        execFileSync(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.Check"],{stdio:"inherit"});
    }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}
