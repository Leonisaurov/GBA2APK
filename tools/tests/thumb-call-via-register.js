"use strict";
const assert=require("node:assert/strict"),path=require("node:path"),fs=require("node:fs"),os=require("node:os"),
    {execFileSync}=require("node:child_process"),{callViaRegister}=require("../thumb-provenance");
const R=0x08000000,root=path.resolve(__dirname,"../..");
function fixture(shift,thumb){
    const r=Buffer.alloc(0x2000),entry=0x280+shift,via=0x420+shift,target=0x4e0+shift,reg=thumb?3:6,
        h=(p,x)=>r.writeUInt16LE(x,p),w=(p,x)=>r.writeUInt32LE(x>>>0,p),bl=(from,to)=>{
            const d=to-from-4;h(from,0xf000|((d>>12)&2047));h(from+2,0xf800|((d>>1)&2047));
        };
    w(0,0xea00007e);r[0xb2]=0x96;w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,R+entry+1);
    const disp=(target-((entry+4)&~3))/4;
    h(entry,0xa000|reg<<8|disp);
    // Keep pointer creation out of a raw ROM word, forcing caller/thunk proof.
    h(entry+2,0x3000|reg<<8|Number(thumb));bl(entry+4,via);
    h(entry+8,0x2166);h(entry+10,0xe7fe);
    h(via,0x4700|reg<<3);
    if(thumb){h(target,0x2055);h(target+2,0x4770);}
    else{w(target,0xe3a00055);w(target+4,0xe12fff1e);}
    return {r,entry,via,target,reg,thumb};
}
const fixtures=[fixture(0,true),fixture(0x104,false)];
for(const f of fixtures){
    const {r,entry,via,target,reg,thumb}=f;
    assert.deepEqual(callViaRegister(r,entry,entry+4),{
        target:R+target+Number(thumb),via:R+via+1,reg,producer:R+entry,
    });
    const mutations=[
        [entry+2,0x6818], // unknown pointer producer
        [entry+4,0xe000], // not a BL pair
        [entry+6,0x46c0],
        [via,0x4780|reg<<3], // BLX not ARMv4T
        [via,0x4701|reg<<3], // reserved BX bits
        [via,0x4700|14<<3], // LR-only thunk is a return
        [via,0x4700|((reg+1)&7)<<3], // wrong worker register
        [via,0xb500], // ordinary function, not transparent veneer
        [entry+2,0x3002|reg<<8], // invalid two-byte-aligned ARM target
        [entry,0xa000|reg<<8], // target overlaps the caller
        [entry,0xa000|reg<<8|((via-((entry+4)&~3))/4)], // target overlaps the thunk
    ];
    for(const [p,x] of mutations){
        const bad=Buffer.from(r);bad.writeUInt16LE(x,p);
        assert.equal(callViaRegister(bad,entry,entry+4),null,"inexact witness at "+p.toString(16));
    }
    assert.equal(callViaRegister(r,entry+2,entry+4),null); // undiscovered producer
}
if(process.argv.includes("--jvm")){
    const d=fs.mkdtempSync(path.join(os.tmpdir(),"thumb-call-via."));
    try{
        for(const [id,f] of fixtures.entries()){
            const rom=path.join(d,id+".gba"),generated=path.join(d,"gen"+id),classes=path.join(d,"classes"+id),
                audit=path.join(d,id+".json"),probe=path.join(d,"Probe.java");
            fs.writeFileSync(rom,f.r);
            execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),rom,"60","--java-dir",generated,
                "--no-cartridge","--profile",path.join(root,"tools/profile-empty.json"),"--audit",audit],{stdio:"pipe"});
            fs.unlinkSync(rom);
            const graph=JSON.parse(fs.readFileSync(audit,"utf8"));
            assert(graph.computedThumbTargets.examples.some(e=>e.site===R+f.entry+4&&e.kind==="bl-call-via-register"&&
               e.target===R+f.target+Number(f.thumb)&&e.otherIncomingEdgesProvenAbsent===false));
            fs.writeFileSync(probe,`package com.gba2apk.game;
class Probe{
 public static void main(String[] args){
   Game g=new Game(new byte[0]);g.stepFrame(700000);
   if(!Program.NO_CARTRIDGE||g.R[0]!=0x55||g.R[1]!=0x66||(g.CPSR&32)==0)throw new AssertionError("native call failed");
 }
}`);
            const src=path.join(root,"java/src/com/gba2apk/game"),list=dir=>fs.readdirSync(dir).filter(f=>f.endsWith(".java")).map(f=>path.join(dir,f)),
                javac=["-d",classes,...list(generated),...list(src),probe];
            try{execFileSync("javac",["--release","8",...javac],{stdio:"pipe"});}
            catch(e){if(e.code!=="ENOENT")throw e;execFileSync("java",["-m","jdk.compiler/com.sun.tools.javac.Main",...javac],{stdio:"pipe"});}
            execFileSync("java",["-cp",classes,"com.gba2apk.game.Probe"],{stdio:"pipe"});
        }
    }finally{fs.rmSync(d,{recursive:true,force:true});}
}
console.log("Thumb BL→BX rN veneer: 2 relocations, 24 denied proofs"+(process.argv.includes("--jvm")?", 2 detached native runs":""));
