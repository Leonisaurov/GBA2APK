"use strict";

// Independently assembled ARMv4T interworking chain. Use the real translator
// from the reset vector (no manual seeds) and remove the authored cartridge
// before running Java. This covers architectural PC/LR/state, not cycle timing.
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync,spawnSync}=require("node:child_process");
const project=path.resolve(__dirname,"../..");
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),"gba-interwork-"));
const base=0x08000000;
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
function run(rel,thumbPhase,mutant=false){
    const dir=fs.mkdtempSync(path.join(scratch,"case-"));
    const rom=Buffer.alloc(rel+0x200);
    const w=(a,v)=>rom.writeUInt32LE(v>>>0,a);
    const h=(a,v)=>rom.writeUInt16LE(v&0xffff,a);
    const reset=rel+0xc0,thumb=rel+0xf0+thumbPhase;
    const bl=thumb+2,veneer=bl+4,arm=(veneer+4)&~3;
    const helper=rel+0x1b0,callee=helper+(mutant?8:0);
    w(0,0xea000000|((reset-8)>>>2));
    rom[0xb2]=0x96;
    w(reset,0xe1a0300f);    // MOV r3, pc
    w(reset+4,0xe59f4000);  // LDR r4, [pc]
    w(reset+8,0xe12fff14);  // BX r4: enter Thumb using pointer's bit zero
    w(reset+12,base+thumb+1);
    h(thumb,0x467a);        // MOV r2, pc: high-register form, no flags
    const delta=callee-(bl+4);
    h(bl,0xf000|((delta>>12)&0x7ff));
    h(bl+2,0xf800|((delta>>1)&0x7ff));
    h(veneer,0x4778);       // BX pc: ARM target derived from this site
    if(arm!==veneer+2) h(veneer+2,0x2701); // poison if veneer falls through
    h(helper,0x4671);       // MOV r1, lr: expose the original BL link tag
    h(helper+2,0x4770);     // BX lr: return in Thumb state
    h(helper+8,0x2103);     // oracle sensitivity: switch helper via actual BL bytes
    h(helper+10,0x4770);
    w(arm,0xe10f5000);      // MRS r5, CPSR; state/flags just after veneer
    w(arm+4,0xe1a0600f);    // MOV r6, pc
    w(arm+8,0xe12fff1f);    // BX pc: ARM remains ARM, PC uses instruction address
    w(arm+12,0xe3a00001);   // poison if ARM BX PC uses next instruction
    w(arm+16,0xe3a0705e);   // MOV r7,#94
    w(arm+20,0xeafffffe);
    const cart=path.join(dir,"fixture.gba"),classes=path.join(dir,"classes");
    fs.writeFileSync(cart,rom);
    execFileSync(process.execPath,[path.join(project,"tools/recompiler.js"),cart,"128",
        "--java-dir",dir,"--profile",path.join(project,"tools/profile-empty.json"),"--no-cartridge"],{cwd:dir,stdio:"pipe"});
    fs.unlinkSync(cart);
    fs.writeFileSync(path.join(dir,"Check.java"),`
package com.gba2apk.game;
final class Check {
    static void eq(String id,int a,int b) {
        if(a!=b) throw new AssertionError(id+": "+Integer.toHexString(a)+" vs "+Integer.toHexString(b));
    }
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        for(int f=0;f<16;f++) {
            Game g=new Game(new byte[0]);
            int state=(f<<28)|0x1f;
            g.CPSR=state;
            g.R[0]=71;
            g.stepFrame(700000);
            eq("Thumb BL tagged link",g.R[1],${base+veneer+1});
            eq("Thumb architectural PC",g.R[2],${base+thumb+4});
            eq("ARM architectural PC",g.R[3],${base+reset+8});
            eq("ARM state at MRS",g.R[5],state);
            eq("ARM PC after veneer",g.R[6],${base+arm+12});
            eq("ARM BX PC executed target",g.R[7],94);
            eq("ARM BX PC skipped poison",g.R[0],71);
            eq("final CPSR",g.CPSR,state);
            eq("final PC",g.R[15],${base+arm+20});
        }
    }
}`);
    execFileSync(java,["-Xmx380m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...sources(dir),...sources(path.join(project,"java/src/com/gba2apk/game"))],{stdio:"pipe"});
    const result=spawnSync(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.Check"],{cwd:dir,encoding:"utf8"});
    if(result.error)throw result.error;
    if(mutant) {
        if(result.status!==1||!result.stderr.includes("AssertionError: Thumb BL tagged link: 3 vs"))
            throw new Error("expected oracle to reject live BL mutation: "+result.stderr);
    } else if(result.status!==0) throw new Error(result.stderr);
}
try {
    for(const rel of [0,0x184]) for(const phase of [0,2]) run(rel,phase);
    run(0x184,2,true);
    console.log("PASS 64 detached ARMv4T interworking states (2 relocations x 2 Thumb alignments x 16 NZCV), one live BL mutation rejected");
} finally {fs.rmSync(scratch,{recursive:true,force:true});}
