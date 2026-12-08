"use strict";

// Exercise the real compiler and JVM on two independently laid out copies.
// The fixture authors the data separately from the Thumb code and literals.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process"),{createHash}=require("node:crypto");
const root=path.resolve(__dirname,"../.."), temp=fs.mkdtempSync(path.join(os.tmpdir(),"crt-compact-cli-")), B=0x08000000;
const specs=[
    {tag:"33",romSize:0x570,veneer:0x154,gate:0x1c0,start:0x102,pool:0x298,data:0x350,
        dst:0x030013c4,srcReg:1,dstReg:6,countReg:4,regs:[2,7],iters:33,order:[1,2,0]},
    {tag:"301",romSize:0x1000,veneer:0xd4,gate:0xe8,start:0x152,pool:0x168,data:0x1e4,
        dst:0x02004024,srcReg:7,dstReg:2,countReg:5,regs:[0,1,3],iters:301,order:[2,0,1]},
];
function build(s) {
    const rom=Buffer.alloc(s.romSize,0xff), stride=s.regs.length*4, total=s.iters*stride;
    const payload=Buffer.alloc(total);
    const expected=i=>i===0?0xe1a00000:i===1?0xe12fff1e:(0xa541ecc7^Math.imul(i+13,0x6c496b29))>>>0;
    for(let i=0;i<total/4;i++)payload.writeUInt32LE(expected(i),i*4);
    assert.equal(payload.copy(rom,s.data),total);
    const mask=s.regs.reduce((v,r)=>v|(1<<r),0);
    const w=(p,n)=>rom.writeUInt32LE(n>>>0,p),h=(p,n)=>rom.writeUInt16LE(n,p);
    rom[0xb2]=0x96;
    w(0,0xea000000|((s.veneer-8)/4));
    w(s.veneer,0xe59fa000); w(s.veneer+4,0xe12fff1a); w(s.veneer+8,B+s.gate+1);
    h(s.gate,0xe000|(((s.start-s.gate-4)/2)&0x7ff));
    for(const [i,p] of s.order.entries()){
        const site=s.start+2*i, delta=s.pool+4*p-((site+4)&~3), reg=[s.srcReg,s.dstReg,s.countReg][p];
        assert.ok(delta>=0&&delta%4===0&&delta/4<=255);
        h(site,0x4800|(reg<<8)|(delta/4));
    }
    const ops=[0xc800|(s.srcReg<<8)|mask,0xc000|(s.dstReg<<8)|mask,0x3800|(s.countReg<<8)|stride,0xd1fb,0xe7ff,0xe7fe];
    ops.forEach((op,i)=>h(s.start+6+i*2,op));
    w(s.pool,B+s.data); w(s.pool+4,s.dst); w(s.pool+8,total);
    const range={id:"authored-initialized-section",kind:"initialized-data",start:B+s.data,bytes:total,hexBytes:payload.toString("hex")};
    return {...s,total,expected,rom,range,sha:createHash("sha256").update(rom).digest("hex")};
}
function compile(s, name, range) {
    const work=path.join(temp,s.tag+"-"+name), input=path.join(work,"cart.gba");
    const out=path.join(work,"java"), audit=path.join(work,"audit.json"), role=path.join(work,"role.json");
    fs.mkdirSync(work);
    fs.writeFileSync(input,s.rom);
    const args=["tools/recompiler.js",input,"128","--profile","tools/profile-empty.json",
        "--no-cartridge","--java-dir",out,"--audit",audit];
    if(range){
        fs.writeFileSync(role,JSON.stringify({romSha256:s.sha,ranges:[range]}));
        args.push("--closed-startup-crt-copy",role);
    }
    execFileSync(process.execPath,args,{cwd:root,stdio:"pipe"});
    fs.unlinkSync(input);
    if(range)fs.unlinkSync(role);
    return {work,out,receipt:JSON.parse(fs.readFileSync(audit,"utf8")),
        files:Object.fromEntries(fs.readdirSync(out).map(n=>[n,fs.readFileSync(path.join(out,n))]))};
}
function runJvm(s,r) {
    const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java", dst=path.join(r.work,"classes");
    const source=path.join(r.work,"CompoundCopyProbe.java");
    const files=dir=>fs.readdirSync(dir).filter(f=>f.endsWith(".java")).map(f=>path.join(dir,f));
    assert.ok(!fs.readdirSync(r.work).some(p=>p.endsWith(".gba")||p==="role.json"));
    fs.mkdirSync(dst);
    fs.writeFileSync(source,`
package com.gba2apk.game;
public final class CompoundCopyProbe{
  static void check(boolean value,String message){if(!value)throw new AssertionError(message);}
  static int expected(int i){return i==0?0xe1a00000:i==1?0xe12fff1e:0xa541ecc7^((i+13)*0x6c496b29);}
  public static void main(String[] argv){
    check(Program.NO_CARTRIDGE,"must be detached");
    Game g=new Game(new byte[0]);
    for(int i=-4;i<${s.total}+4;i++)g.wb(${s.dst}+i,0x73);
    g.stepLogicFrame(700000);
    for(int i=0;i<${s.total/4};i++)check(g.rw(${s.dst}+i*4)==expected(i),"destination word "+i);
    check(g.rw(${s.dst}-4)==0x73737373&&g.rw(${s.dst+s.total})==0x73737373,"neighbor guard");
    check(g.R[${s.srcReg}]==${B+s.data+s.total}&&g.R[${s.dstReg}]==${s.dst+s.total},"pointer writebacks");
    check(g.R[${s.countReg}]==0,"count must finish");
  }
}`);
    execFileSync(java,["-Xmx260m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",dst,...files(r.out),...files(path.join(root,"java/src/com/gba2apk/game")),source],
        {cwd:r.work,stdio:"pipe"});
    execFileSync(java,["-Xmx128m","-cp",dst,"com.gba2apk.game.CompoundCopyProbe"],{cwd:r.work,stdio:"pipe"});
}
try{
    for(const spec of specs){
        const s=build(spec),stock=compile(s,"stock"),complete=compile(s,"complete",s.range), p=complete.receipt.closedStartupCrtCopy;
        assert.equal(p?.status,"lowered-one-closed-copy",JSON.stringify(p));
        assert.equal(p.iterations,s.iters);
        assert.equal(p.site,B+s.start+6);
        assert.equal(p.lanes,s.regs.length);
        assert.equal(p.admission,false);
        assert.equal(complete.receipt.reachableEmittedBlocks,stock.receipt.reachableEmittedBlocks);
        runJvm(s,complete);
        const missingLast=compile(s,"missing-word",{...s.range,bytes:s.range.bytes-4,hexBytes:s.range.hexBytes.slice(0,-8)});
        assert.equal(missingLast.receipt.closedStartupCrtCopy?.status,"baseline-retained");
        assert.deepEqual(missingLast.files,stock.files);
        const badLast=compile(s,"changed-last-byte",{...s.range,hexBytes:s.range.hexBytes.slice(0,-2)
            +(parseInt(s.range.hexBytes.slice(-2),16)^255).toString(16).padStart(2,"0")});
        assert.equal(badLast.receipt.closedStartupCrtCopy?.status,"baseline-retained");
        assert.deepEqual(badLast.files,stock.files);
    }
    console.log("Closed CRT compact CLI: 33 and 301 detached JVM iterations, 969 words, four exact stock rollbacks");
}finally{
    fs.rmSync(temp,{recursive:true,force:true});
}
