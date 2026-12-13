"use strict";
// Real detached ARM/Thumb guests exercise Direct Sound DMA gating by SOUNDCNT_X.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."), java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
if(process.argv.length>3)throw Error("usage: node detached-fifo-master-gate.js [trusted-mGBA-libretro.so]");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-fifo-master-gate-"));
const base=0x08000000,sink=0x02000940,mark=0x345ecb91;
// mGBA 26b7884 src/gba/timer.c gates FIFO sampling on master enable,
// but must still tick the selected timer and assert its own IRQ.
const cases=[];
for(const t of [0,1])for(const fifo of [0,1])for(const dma of [1,2])cases.push({t,fifo,dma});
const observations=8;
function run(cmd,args){
    const p=spawnSync(cmd,args,{cwd:root,encoding:"utf8",timeout:65000});
    if(p.error)throw p.error;
    assert.equal(p.status,0,p.stdout+p.stderr);return p.stdout.trim();
}
function fixture(thumb,layout){
    const rom=Buffer.alloc(0x4000), boot=layout?0x1c0:0xc0,
        entry=layout?(thumb?0x512:0x510):0x400, step=0x300;
    const regs=layout?[6,3,4]:[0,1,2], [io,val,out]=regs;
    const w=(at,v)=>rom.writeUInt32LE(v>>>0,at);
    let pc=entry,pool=entry+0x180;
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
    w(boot,0xe321f0df); // Disable CPU IRQ; no external wake source.
    if(thumb){w(boot+4,0xe59f0000);w(boot+8,0xe12fff10);w(boot+12,base+entry+1);}
    else w(boot+4,0xea000000|((entry-boot-12)>>2));
    const result=[];
    for(const [i,{t,fifo,dma}] of cases.entries()){
        const begin=entry+i*step, ioBase=0x04000000, source=0x02002000;
        pc=begin;pool=(begin+0x180+3)&~3;
        lit(out,sink);
        function put(addr,size,v){
            lit(io,addr);lit(val,v);mem(false,size,val,io,0);
        }
        const timer=ioBase+0x100+4*t, regs=ioBase+0xb0+12*dma, dst=ioBase+0xa0+4*fifo, irq=ioBase+0x202;
        const route=(0x300<<(4*fifo))|(t<<(10+4*fifo)), control=0xf440;
        const td=(1<<(8+dma))|(1<<(3+t)), timerFlag=(1<<(3+t));
        put(ioBase+0x84,1,0);
        put(ioBase+0x82,1,route|(0x8800));
        put(irq,1,0xffff);
        for(let slot=0;slot<4;slot++)put(source+4*slot,2,0x12345678+0x4030201*slot);
        put(regs,2,source);put(regs+4,2,dst);put(regs+8,2,0xf4400004);
        put(timer,2,0x00c0ffb0); // no exact cycle claim; enough elapsed to see the timer IRQ
        function phase(index){
            lit(7,128);
            const loop=pc;
            op(thumb?0x3f01:0xe2577001);
            op(thumb?(0xd100|(((loop-pc-4)>>1)&255)):(0x1a000000|(((loop-pc-8)>>2)&0xffffff)));
            const reads=[irq,regs+10,ioBase+0x84,ioBase+0x82];
            for(const [j,a] of reads.entries()){
                lit(io,a);mem(true,1,val,io,0);mem(false,2,val,out,(index*4+j)*4);
            }
        }
        phase(0);
        put(ioBase+0x84,1,0x80);
        phase(1);
        put(timer+2,1,0);put(regs+10,1,0);
        result.push([timerFlag,control,0,route,td,control&0x7fff,0x80,route]);
        lit(out,sink+observations*4);lit(val,mark);mem(false,2,val,out,0);
        op(thumb?0x2000|(val<<8):0xe3a00000|(val<<12));
        op(thumb?0xdf03:0xef030000);
        branch(pc);
        assert.ok(pc<begin+0x180&&pool<=begin+step);
    }
    return {rom,result,entry,step,boot};
}
const probe=(f,thumb)=>`package com.gba2apk.game;
final class FifoMasterGate {
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge still present");
        for(int row=0;row<${cases.length};row++){
            Game g=new Game(new byte[0]);
            g.psr(${thumb?0xff:0xdf});g.R[15]=${base+f.entry}+row*${f.step};
            g.stepLogicFrame(8000);
            for(int i=0;i<${observations+1};i++)System.out.printf("%08x ",g.rw(${sink}+i*4));
            System.out.println();
        }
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
    assert.equal(words.length,observations);
    return words;
}
try {
    for(const layout of [0,1])for(const thumb of [false,true]){
        const d=fs.mkdtempSync(path.join(tmp,"guest-")),cart=path.join(d,"guest.gba"),
            gen=path.join(d,"generated"), classes=path.join(d,"classes"),f=fixture(thumb,layout);
        const label=`${thumb?"Thumb":"ARM"} layout=${layout}`;
        const p=path.join(d,"FifoMasterGate.java"),profile=path.join(d,"profile.json");
        const seeds=cases.map((_,i)=>base+f.entry+i*f.step+Number(thumb));
        fs.writeFileSync(p,probe(f,thumb));
        fs.writeFileSync(profile,JSON.stringify({seeds,relocations:[]}));
        fs.mkdirSync(classes);
        if(oracle){
            for(const [i,expected] of f.result.entries()){
                const next=f.entry+i*f.step, cold=Buffer.from(f.rom);
                if(thumb)cold.writeUInt32LE(base+next+1,f.boot+12);
                else cold.writeUInt32LE((0xea000000|((next-f.boot-12)>>2))>>>0,f.boot+4);
                fs.writeFileSync(cart,cold);
                const reference=run("python3",["-c",python,"tools/tests/dma-writeonly-openbus-oracle.py",
                    oracle,cart,String(observations)]);
                assert.deepEqual(decode(reference),expected,`mGBA ${label} row ${i}`);
            }
            console.log("mGBA matches cold starts: "+label);
        }
        fs.writeFileSync(cart,f.rom);
        run(process.execPath,["tools/recompiler.js",cart,"320","--profile",profile,
            "--java-dir",gen,"--no-cartridge","--audit",path.join(d,"report.json")]);
        fs.unlinkSync(cart);
        run(java,["-XX:-UsePerfData","-Xmx320m","-XX:ActiveProcessorCount=1",
            "-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8","-d",classes,
            ...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),p]);
        const actual=run(java,["-XX:-UsePerfData","-Xmx120m","-cp",classes,
            "com.gba2apk.game.FifoMasterGate"]).split(/ *\n/).map(row=>decode(row));
        for(const [i,expected] of f.result.entries())
            assert.deepEqual(actual[i],expected,`${label} row ${i}: ${JSON.stringify(cases[i])}`);
    }
    console.log(`PASS ${cases.length*4} fifo-master-gate sequences, ${cases.length*observations*4} observations, FIFO DMA waits for master power; timer IRQ still runs.`);
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
