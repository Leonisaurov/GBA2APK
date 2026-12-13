"use strict";
// Real detached ARM/Thumb guests exercise Wave RAM writes across two idle banks and separate MMIO control registers.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."), java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
if(!oracle||process.argv.length>3)throw Error("usage: node detached-wave-ram-width-gap.js trusted-mGBA-libretro.so");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-wave-lanes-"));
const base=0x08000000,sink=0x02000940,mark=0x345ecb91;
// The stock native backend's 32-bit MMIO shadow is shared between both
// banks. Java preserves untouched lanes in the addressed physical bank.
// This isolates the disagreement without asserting either is real hardware.
const cases=[],observations=4;
for(const crossBank of [false,true])for(const bank of [0,0x40])for(const slot of [0x90,0x94,0x98,0x9c])
    for(const [width,lane,patch] of [[0,0,0x39],[0,1,0xe3],[0,2,0xa8],[0,3,0x8c],
        [1,0,0x2457],[1,2,0xbd70],[2,0,0x90cbe631]])
        cases.push({crossBank,bank,slot,width,lane,patch});
function run(cmd,args){
    const p=spawnSync(cmd,args,{cwd:root,encoding:"utf8",timeout:65000});
    if(p.error)throw p.error;
    assert.equal(p.status,0,p.stdout+p.stderr);return p.stdout.trim();
}
function fixture(thumb,layout){
    const rom=Buffer.alloc(0x10000), boot=layout?0x1c0:0xc0,
        entry=layout?(thumb?0x512:0x510):0x400, step=0x180;
    const regs=layout?[6,3,4]:[0,1,2], [io,val,out]=regs;
    const w=(at,v)=>rom.writeUInt32LE(v>>>0,at);
    let pc=entry,pool=entry+0xa0;
    function op(v){if(thumb)rom.writeUInt16LE(v,pc);else w(pc,v);pc+=thumb?2:4;}
    function lit(r,v){
        const d=pool-(thumb?((pc+4)&~3):pc+8);
        assert.ok(d>=0 && d<=1020);
        op(thumb?0x4800|(r<<8)|(d>>>2):0xe59f0000|(r<<12)|d);
        w(pool,v);pool+=4;
    }
    function mem(load,size,rd,rn,off){
        if(thumb){
            assert.ok(off>=0 && (off>>size)<32);
            op((load?[0x7800,0x8800,0x6800]:[0x7000,0x8000,0x6000])[size]|
                ((off>>size)<<6)|(rn<<3)|rd);
        }else{
            const u=off>=0?0x800000:0, n=Math.abs(off);
            const code=size===1?(load?0xe15000b0:0xe14000b0)|((n&0xf0)<<4)|(n&15):
                (load?0xe5100000:0xe5000000)|(size===0?0x400000:0)|n;
            op(code|u|(rn<<16)|(rd<<12));
        }
    }
    const branch=dest=>op(thumb?0xe000|(((dest-pc-4)>>1)&0x7ff):
        0xea000000|(((dest-pc-8)>>2)&0xffffff));
    w(0,0xea000000|((boot-8)>>2));rom[0xb2]=0x96;
    w(boot,0xe321f0df); // Disable asynchronous CPU IRQ.
    if(thumb){w(boot+4,0xe59f0000);w(boot+8,0xe12fff10);w(boot+12,base+entry+1);}
    else w(boot+4,0xea000000|((entry-boot-12)>>2));
    const reference=[],detached=[];
    for(const [i,{crossBank,bank,slot,width,lane,patch}] of cases.entries()){
        const begin=entry+i*step;
        pc=begin;pool=(begin+0xb0+3)&~3;
        lit(out,sink+i*observations*4);
        function storeReg(address,size,value){
            lit(io,0x04000000+address);lit(val,value);mem(false,size,val,io,0);
        }
        function capture(j,address,size){
            lit(io,0x04000000+address);mem(true,size,val,io,0);mem(false,2,val,out,j*4);
        }
        const selected=(0x12345678^(((slot-0x90)+layout)<<12))>>>0;
        const neighbor=(0x89abcdef^(((slot-0x90)+layout)<<12))>>>0;
        storeReg(0x84,1,0x80);
        if(crossBank){
            storeReg(0x70,1,bank);storeReg(slot,2,selected);
            storeReg(0x70,1,bank^0x40);storeReg(slot,2,neighbor);
        }else{
            storeReg(0x70,1,bank^0x40);storeReg(slot,2,neighbor);
            storeReg(0x70,1,bank);storeReg(slot,2,selected);
        }
        storeReg(0x70,1,bank);
        capture(0,slot,2);  // Bank contains its original full word.
        storeReg(slot+lane,width,patch);
        capture(1,slot,2);
        storeReg(0x70,1,bank^0x40);
        capture(2,slot,2);  // Non-target bank remains untouched.
        capture(3,0x84,1); // Sound on, channel 3 never playing.
        const mask=width===2?~0:((1<<(8<<width))-1)<<(lane*8);
        const merge=word=>((word&~mask)|(patch<<(lane*8)))>>>0;
        reference.push([selected,merge(crossBank?neighbor:selected),neighbor,0x80]);
        detached.push([selected,merge(selected),neighbor,0x80]);
        branch(begin+step);
        assert.ok(pc<begin+0xb0&&pool<=begin+step);
    }
    pc=entry+cases.length*step;pool=(pc+0x30+3)&~3;
    lit(out,sink+cases.length*observations*4);lit(val,mark);mem(false,2,val,out,0);
    op(thumb?0x2000|(val<<8):0xe3a00000|(val<<12));
    op(thumb?0xdf03:0xef030000);branch(pc);
    return {rom,reference,detached};
}
const probe=`package com.gba2apk.game;
final class WaveRamWidthGap {
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge still present");
        Game g=new Game(new byte[0]);
        g.stepLogicFrame(50000);
        for(int i=0;i<${cases.length*observations+1};i++)System.out.printf("%08x ",g.rw(0x02000940+i*4));
    }
}`;
const python=String.raw`
from pathlib import Path
import runpy,struct,sys
capture=runpy.run_path(sys.argv[1])["snapshot"]
state=capture(Path(sys.argv[2]),Path(sys.argv[3]).read_bytes())
count=int(sys.argv[4])
marker=struct.pack("<I",0x345ecb91)
pos=state.find(marker)
assert pos>=count*4 and state.find(marker,pos+1)==-1
print(" ".join("%08x"%n for n in struct.unpack_from(f"<{count+1}I",state,pos-count*4)))
`;
const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
function decode(s){
    assert.match(s,/^(?:[0-9a-f]{8} )*[0-9a-f]{8}$/);
    const words=s.split(" ").map(v=>parseInt(v,16));
    assert.equal(words.pop(),mark,"guest completion");
    assert.equal(words.length,cases.length*observations);
    return cases.map((_,i)=>words.slice(i*observations,(i+1)*observations));
}
try {
    let contrasts=0;
    const p=path.join(tmp,"WaveRamWidthGap.java");
    fs.writeFileSync(p,probe);
    for(const layout of [0,1])for(const thumb of [false,true]){
        const d=fs.mkdtempSync(path.join(tmp,"guest-")),cart=path.join(d,"guest.gba"),
            gen=path.join(d,"generated"), classes=path.join(d,"classes"),f=fixture(thumb,layout);
        const label=`${thumb?"Thumb":"ARM"} layout=${layout}`;
        fs.mkdirSync(classes);fs.writeFileSync(cart,f.rom);
        {
            const reference=run("python3",["-c",python,"tools/tests/dma-writeonly-openbus-oracle.py",
                oracle,cart,String(cases.length*observations)]);
            assert.deepEqual(decode(reference),f.reference,"mGBA "+label);
            console.log("mGBA matches: "+label);
        }
        run(process.execPath,["tools/recompiler.js",cart,"320","--profile","tools/profile-empty.json",
            "--java-dir",gen,"--no-cartridge","--audit",path.join(d,"report.json")]);
        fs.unlinkSync(cart);
        run(java,["-XX:-UsePerfData","-Xmx320m","-XX:ActiveProcessorCount=1",
            "-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8","-d",classes,
            ...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),p]);
        const actual=decode(run(java,["-XX:-UsePerfData","-Xmx120m","-cp",classes,
            "com.gba2apk.game.WaveRamWidthGap"]));
        for(const [i,expected] of f.detached.entries()){
            for(const [j,val] of actual[i].entries())if(f.reference[i][j]!==val)contrasts++;
            assert.deepEqual(actual[i],expected,`${label} write #${i}: ${JSON.stringify(cases[i])}`);
        }
    }
    assert.equal(contrasts,192);
    console.log(`PASS ${cases.length*4} idle wave-bank sequences, ${cases.length*observations*4} observations; ${contrasts} model contrasts after bank switches, same-bank writes and full-word controls agree.`);
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
