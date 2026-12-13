"use strict";
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),assert=require("node:assert/strict");
const {execFileSync}=require("node:child_process");
const repo=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-byte-beats-"));
const run=(bin,args,env=process.env)=>execFileSync(bin,args,{encoding:"utf8",cwd:repo,env,timeout:90000}).trim();
const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const core=process.env.MGBA_CORE;
assert(core,"pass an absolute MGBA_CORE pointing to a trusted stock libretro core");
function build(thumb,bank){
    const rom=Buffer.alloc(0x600,0xff),arm=[],lits=[];
    rom.writeUInt32LE(0xea00002e,0);rom[0xb2]=0x96;
    const lit=(reg,value)=>{lits.push([arm.length,reg,value]);arm.push(0)};
    const start=0x180+thumb*0x100; // Bank variants retain identical timed bytes and addresses.
    lit(0,0x04000100);lit(1,0x02000000);lit(4,0x02000300);
    lit(5,(bank-2)*0x1000000+0x700);lit(7,(bank-2)*0x1000000+0x704);
    lit(2,0x81234566);arm.push(0xe7812005);
    lit(2,0xa65d78d3);arm.push(0xe7812007);
    arm.push(0xe3a020a9);lit(6,0x00800000);lit(3,0x08000000+start+thumb);arm.push(0xe12fff13);
    for(const [i,r,v] of lits){
        const off=(arm.length-i-2)*4;
        arm[i]=0xe59f0000+(r<<12)+off;
        arm.push(v);
    }
    arm.forEach((op,i)=>rom.writeUInt32LE(op>>>0,0xc0+4*i));
    const guest=thumb?[0x6006]:[0xe5806000];
    for(let i=0;i<12;i++)guest.push(...(thumb?[0x554a,0x57cb,0x5dce]:[0xe7c12005,0xe19130d7,0xe7d16007]));
    guest.push(...(thumb?[0x60a3,0x6126,0xe7ff]:[0xe5843008,0xe5846010,0xeaffffff]));
    const stop=start+guest.length*(thumb?2:4);
    guest.push(...(thumb?[0x8806,0x6066,0x594d,0x60e5,0x2600,0x8046,0x2501,0x6025,0xe7fe]:
        [0xe1d060b0,0xe5846004,0xe7915005,0xe584500c,0xe3a06000,0xe1c060b2,0xe3a05001,0xe5845000,0xeafffffe]));
    guest.forEach((op,i)=>thumb?rom.writeUInt16LE(op,start+i*2):rom.writeUInt32LE(op>>>0,start+i*4));
    return {rom,sample:0x08000000+stop+thumb,done:0x08000000+start+(guest.length-1)*(thumb?2:4)};
}
try{
    const test=path.join(tmp,"ByteBeatProbe.java");
    fs.writeFileSync(test,`package com.gba2apk.game;
final class ByteBeatProbe {
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        Game g=new Game(new byte[0]);g.stepLogicFrame(900000);
        int a=0x02000300;
        if(g.rw(a)!=1||g.rw(a+8)!=-45||g.rw(a+12)!=0x812345a9||g.rw(a+16)!=0xd3
                ||g.R[15]!=Integer.parseUnsignedInt(args[0],16))
            throw new AssertionError(String.format("guest receipt: %08x %08x %08x %08x pc=%08x",
                    g.rw(a),g.rw(a+8),g.rw(a+12),g.rw(a+16),g.R[15]));
        System.out.println(g.rh(a+4));
    }
}`);
    for(const thumb of [0,1]){
        const receipts=[];
        for(const bank of [2,3]){
            const dir=path.join(tmp,`${thumb}-${bank}`),gen=path.join(dir,"src");
            fs.mkdirSync(dir);
            const {rom,sample,done}=build(thumb,bank);
            const cart=path.join(dir,"test.gba"),audit=path.join(dir,"audit.json");
            fs.writeFileSync(cart,rom);
            const native=+run("python3",[path.join(__dirname,"byte-reference.py"),core,cart,done.toString(16)]);
            run(process.execPath,["tools/recompiler.js",cart,"4096","--profile","tools/profile-empty.json",
                "--no-cartridge","--audit",audit,"--java-dir",gen,"--cart-fetch-timing","--workram-beat-accounting"]);
            const report=JSON.parse(fs.readFileSync(audit));
            assert.equal(report.findings.missingStaticEdges,0);
            assert.equal(report.findings.unloweredSites,0);
            const generated=sources(gen).map(p=>fs.readFileSync(p,"utf8")).join("\n");
            assert(generated.includes(`case 0x${sample.toString(16)}:`),"sample lacks its real dispatch entry");
            const classes=path.join(dir,"classes");
            fs.unlinkSync(cart);
            run("java",["-Xmx256m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
                "-d",classes,...sources(gen),...sources(path.join(repo,"java/src/com/gba2apk/game")),test]);
            const actual=+run("java",["-Xmx96m","-cp",classes,"com.gba2apk.game.ByteBeatProbe",done.toString(16)],
                {...process.env,GBA2APK_REQUIRE_DETACHED:"1"});
            console.log(`thumb=${thumb} bank=${bank} stock=${native} detached=${actual}`);
            receipts.push([native,actual]);
        }
        const [slow,fast]=receipts;
        assert.equal(slow[0]-fast[0],72,"stock EWRAM vs IWRAM data-beat delta");
        assert.equal(slow[1]-fast[1],process.env.BYTE_BEATS_BASELINE?0:72,"detached byte-beat delta");
    }
    console.log("PASS 4 cold stock/detached byte-lane receipts with signed/unsigned loads and unchanged upper store lanes");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
