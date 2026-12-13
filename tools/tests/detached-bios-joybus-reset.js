"use strict";
// Real detached ARM/Thumb guests exercise BIOS serial reset and the driverless JoyBus register bank.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."), java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
if(process.argv.length>3)throw Error("usage: node detached-bios-joybus-reset.js [trusted-mGBA-libretro.so]");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-bios-joybus-reset-"));
const base=0x08000000,sink=0x02000940,mark=0x345ecb91;
// mGBA 26b7884 src/gba/bios.c _RegisterRamReset, serial group.
const RCNT=0x134, CNT=0x140, RX=0x150, TX=0x154, STAT=0x158;
const cases=[];
for(const mode of [0,0x8000,0xc000])for(const flags of [0,0x20,0x40,0x60,0x80,0xa0,0xc0,0xe0])
    cases.push({mode,flags});
const reads=[[1,CNT],[2,RX],[2,TX],[1,STAT],[0,RCNT+1],[1,0x82],[1,0x88],[1,0x132]];
function run(cmd,args){
    const p=spawnSync(cmd,args,{cwd:root,encoding:"utf8",timeout:65000});
    if(p.error)throw p.error;
    assert.equal(p.status,0,p.stdout+p.stderr);return p.stdout.trim();
}
function fixture(thumb,layout){
    const rom=Buffer.alloc(0x4000), boot=layout?0x1c0:0xc0,
        entry=layout?(thumb?0x512:0x510):0x400, step=0x200;
    const regs=layout?[6,3,4]:[0,1,2], [io,val,out]=regs;
    const w=(at,v)=>rom.writeUInt32LE(v>>>0,at);
    let pc=entry,pool=entry+0x140;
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
    w(boot,0xe321f0df); // Disable CPU IRQ; deliberately not simulating an attached device.
    if(thumb){w(boot+4,0xe59f0000);w(boot+8,0xe12fff10);w(boot+12,base+entry+1);}
    else w(boot+4,0xea000000|((entry-boot-12)>>2));
    const result=[];
    for(const [i,{mode,flags}] of cases.entries()){
        const begin=entry+i*step;
        pc=begin;pool=(begin+0x140+3)&~3;
        lit(out,sink+i*reads.length*4);
        function put(reg,size,v){
            lit(io,0x04000000+reg);lit(val,v);mem(false,size,val,io,0);
        }
        const joyStat=(1+i%3)<<4, send=(0x876513ac+i*35)>>>0, received=(0x9952ce17-i*13)>>>0;
        put(RCNT,1,0x8000);
        put(CNT,1,0x0045);
        put(RX,2,received);
        put(TX,2,send);
        // Driverless GPIO allows a raw status seed. Some sequences seed
        // pending clear to distinguish the reset's explicit TX write.
        const originalStatus=joyStat|(i&2?8:0);
        put(STAT,1,originalStatus);
        put(RCNT,1,mode);
        put(0x82,1,0x3301);put(0x88,1,0x4300);put(0x132,1,0x0311);
        op(thumb?0x2000|flags:0xe3a00000|flags);
        op(thumb?0xdf01:0xef010000);
        const reset=(flags&0x20)!==0,sound=(flags&0x40)!==0;
        for(const [j,[size,offset]] of reads.entries()){
            lit(io,0x04000000+offset);
            mem(true,size,val,io,0);mem(false,2,val,out,j*4);
        }
        result.push([reset?0:0x45,reset?0:received,reset?0:send,originalStatus|(reset?8:0),
            reset?0x80:mode>>>8,sound?0:0x3301,sound?0x200:0x4300,0x0311]);
        branch(begin+step);
        assert.ok(pc<begin+0x140&&pool<=begin+step);
    }
    pc=entry+cases.length*step;pool=(pc+0x30+3)&~3;
    lit(out,sink+cases.length*reads.length*4);lit(val,mark);mem(false,2,val,out,0);
    op(thumb?0x2000|(val<<8):0xe3a00000|(val<<12));
    op(thumb?0xdf03:0xef030000);branch(pc);
    return {rom,result};
}
const probe=`package com.gba2apk.game;
final class BiosJoyBusReset {
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge still present");
        Game g=new Game(new byte[0]);
        g.stepLogicFrame(20000);
        for(int i=0;i<${cases.length*reads.length+1};i++)System.out.printf("%08x ",g.rw(0x02000940+i*4));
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
    assert.equal(words.length,cases.length*reads.length);
    return cases.map((_,i)=>words.slice(i*reads.length,(i+1)*reads.length));
}
try {
    const p=path.join(tmp,"BiosJoyBusReset.java");
    fs.writeFileSync(p,probe);
    for(const layout of [0,1])for(const thumb of [false,true]){
        const d=fs.mkdtempSync(path.join(tmp,"guest-")),cart=path.join(d,"guest.gba"),
            gen=path.join(d,"generated"), classes=path.join(d,"classes"),f=fixture(thumb,layout);
        const label=`${thumb?"Thumb":"ARM"} layout=${layout}`;
        fs.mkdirSync(classes);fs.writeFileSync(cart,f.rom);
        if(oracle){
            const reference=run("python3",["-c",python,"tools/tests/dma-writeonly-openbus-oracle.py",
                oracle,cart,String(cases.length*reads.length)]);
            assert.deepEqual(decode(reference),f.result,"mGBA "+label);
            console.log("mGBA matches: "+label);
        }
        run(process.execPath,["tools/recompiler.js",cart,"320","--profile","tools/profile-empty.json",
            "--java-dir",gen,"--no-cartridge","--audit",path.join(d,"report.json")]);
        fs.unlinkSync(cart);
        run(java,["-XX:-UsePerfData","-Xmx320m","-XX:ActiveProcessorCount=1",
            "-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8","-d",classes,
            ...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),p]);
        const actual=decode(run(java,["-XX:-UsePerfData","-Xmx120m","-cp",classes,
            "com.gba2apk.game.BiosJoyBusReset"]));
        for(const [i,expected] of f.result.entries())
            assert.deepEqual(actual[i],expected,`${label} reset #${i}: ${JSON.stringify(cases[i])}`);
    }
    console.log(`PASS ${cases.length*4} BIOS JoyBus reset sequences, ${cases.length*reads.length*4} observations, serial mask and unrelated sound/keypad controls.`);
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
