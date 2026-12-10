"use strict";

// ARMv4T condition truth table, expressed independently of compiler code.
// Rows indexed by encoded N:Z:C:V, bits indexed by condition (EQ through AL).
// NV (condition 15) means never on ARMv4T and is not a Thumb Bcc encoding.
const truth=[
    0xf0f0,0x0f0f,0xcccc,0x3333,0xff00,0x00ff,0xaaaa,0x5555,
    0x0c0c,0xf3f3,0xaa55,0x55aa,0x0a05,0xf5fa,0xffff,0x0000
];
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync,spawnSync}=require("node:child_process");
const repo=path.resolve(__dirname,"../..");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-condition-family-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const base=0x08000000,sink=0x02000100;
function fixture(dir,thumb,reverse,mutate){
    const rom=Buffer.alloc(0x500);
    const w=(at,x)=>rom.writeUInt32LE(x>>>0,at);
    const h=(at,x)=>rom.writeUInt16LE(x&0xffff,at);
    const ab=(at,to,cond=14)=>w(at,(cond<<28)|0x0a000000|(((to-at-8)>>2)&0xffffff));
    const tb=(at,to,cond)=>h(at,(cond===undefined?0xe000:0xd000|(cond<<8))|
        (((to-at-4)>>1)&(cond===undefined?0x7ff:0xff)));
    const reset=reverse?0x1d4:0xc0;
    const start=thumb?reset+(reverse?0x2a:0x24):reset;
    ab(0,reset);rom[0xb2]=0x96;
    if(thumb){
        w(reset,0xe59f3000);w(reset+4,0xe12fff13);w(reset+8,base+start+1);
    }
    // One cell per condition; the taken block can be laid out before or after
    // the guard. Temp r0/r1 are initialized independently for every condition.
    const count=thumb?14:16, stride=thumb?16:32,
        branchCond=c=>mutate&&c===8?9:c;
    for(let c=0;c<count;c++){
        const at=start+c*stride, offset=c*8;
        if(thumb){
            const guard=reverse?at+8:at+2,taken=reverse?at+2:at+8,join=at+10;
            if(reverse){tb(at,guard);h(at+2,0x4620);tb(at+4,join);}
            else h(at,0x4628);
            tb(guard,taken,branchCond(c));
            if(reverse) {
                // Failed branch falls through to shared store with false marker.
                // r0 is preinitialized at the end of previous cell (or by host).
            } else {tb(at+4,join);h(at+8,0x4620);}
            h(join,0x6010|(offset<<4)); // STR r0,[r2,#offset]
            h(at+12,0x4628);           // MOV r0,r5, no flags
            h(at+14,0x46c0);
        } else {
            w(at,0xe3a00023);            // MOV r0,#false
            w(at+4,(branchCond(c)<<28)|0x03a0005e); // predicated MOV, S clear
            w(at+8,0xe5820000|offset);    // first word observes ARM predication
            w(at+12,0xe3a01023);         // second word observes branch
            ab(at+16,at+24,c);ab(at+20,at+28);w(at+24,0xe3a0105e);
            w(at+28,0xe5821000|(offset+4));
        }
    }
    const done=start+count*stride;
    if(thumb) tb(done,done); else ab(done,done);
    const cart=path.join(dir,"test.gba");fs.writeFileSync(cart,rom);
    return {cart,count,done};
}
function test(thumb,reverse,mutate){
    const dir=fs.mkdtempSync(path.join(temp,"case-"));
    const {cart,count,done}=fixture(dir,thumb,reverse,mutate);
    execFileSync(process.execPath,[path.join(repo,"tools/recompiler.js"),cart,"256","--java-dir",dir,
        "--profile",path.join(repo,"tools/profile-empty.json"),"--no-cartridge"],{cwd:dir,stdio:"pipe"});
    fs.unlinkSync(cart);
    const check=path.join(dir,"Check.java"),classes=path.join(dir,"classes");
    fs.writeFileSync(check,`
package com.gba2apk.game;
final class Check {
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected detached");
        int[] truth={${truth.join(",")}};
        for(int f=0;f<16;f++){
            Game g=new Game(new byte[0]);
            g.R[0]=g.R[5]=0x23;g.R[4]=0x5e;g.R[2]=${sink};
            g.CPSR=(f<<28)|0x1f;
            g.stepFrame(600000);
            for(int c=0;c<${count};c++){
                int expect=(truth[c]&(1<<f))!=0?0x5e:0x23;
                int actual=g.rw(${sink}+8*c);
                if(actual!=expect)throw new AssertionError("condition "+c+" flags "+f+
                    " expected "+expect+" actual "+actual);
                if(!${thumb}&&g.rw(${sink}+8*c+4)!=expect)
                    throw new AssertionError("ARM branch condition "+c+" flags "+f);
            }
            if(g.CPSR!=((f<<28)|${thumb?0x3f:0x1f})||g.R[15]!=${base+done})
                throw new AssertionError("conditions did not preserve flags and terminal PC");
        }
    }
}`);
    execFileSync(java,["-Xmx380m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...src(dir),...src(path.join(repo,"java/src/com/gba2apk/game"))],{stdio:"pipe"});
    const r=spawnSync(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.Check"],{cwd:dir,encoding:"utf8"});
    if(r.error)throw r.error;
    if(mutate){
        if(r.status!==1||!r.stderr.includes("AssertionError: condition 8 flags 0"))
            throw new Error("oracle did not detect HI-to-LS mutation: "+r.stderr);
    } else if(r.status!==0) throw new Error(r.stderr);
}
try {
    test(false,false,false);
    test(true,false,false);
    test(true,true,false);
    test(true,true,true);
    console.log("PASS 960 detached ARMv4T predicate/branch checks (all NZCV; forward ARM/Thumb and backward Thumb); live HI-to-LS mutation rejected");
} finally {fs.rmSync(temp,{recursive:true,force:true});}
