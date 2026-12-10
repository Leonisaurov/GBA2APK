"use strict";
// Original ARM/Thumb readback of timer control byte/halfword/word lanes.
// mGBA uses the written count-up bit for channels 1-3 only; its register
// readback retains the programmed bit even for Timer0.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."), java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
if(process.argv.length>3)throw Error("usage: node detached-timer-control-lanes.js [trusted-mGBA-libretro.so]");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-timer-control-"));
const base=0x08000000,sink=0x02000400,mark=0x6ca58e91;
const cases=[];
for(let timer=0;timer<4;timer++){
    for(const [width,lane,value] of [[0,2,4],[0,3,255],[1,2,0x7f],[0,2,0x43],
                                    [2,0,0x007e2913],[2,0,0xff052845],[1,2,0]]){
        cases.push([timer,width,lane,value]);
    }
}
const reads=[[0,2],[0,3],[1,2],[2,0]];
function run(cmd,args){
    const p=spawnSync(cmd,args,{cwd:root,encoding:"utf8",timeout:65000});
    if(p.error)throw p.error;
    assert.equal(p.status,0,p.stdout+p.stderr);return p.stdout.trim();
}
function fixture(thumb,layout){
    const rom=Buffer.alloc(0x40100), boot=layout?0x1c0:0xc0,
        entry=layout?(thumb?0x512:0x510):0x400, step=0xc0;
    const regs=layout?[6,3,4]:[0,1,2], [io,val,out]=regs;
    const w=(at,v)=>rom.writeUInt32LE(v>>>0,at);
    let pc=entry,pool=entry+0x90;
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
    w(boot,0xe321f0df); // Disable CPU IRQ; adjacent IE/IME are isolation sentinels.
    if(thumb){w(boot+4,0xe59f0000);w(boot+8,0xe12fff10);w(boot+12,base+entry+1);}
    else w(boot+4,0xea000000|((entry-boot-12)>>2));
    const result=[];
    const ctl=[0,0,0,0];
    for(const [i,[timer,width,lane,value]] of cases.entries()){
        const begin=entry+i*step;
        pc=begin;pool=(begin+0x90+3)&~3;
        lit(io,0x04000100+timer*4);lit(out,sink+i*reads.length*4);
        lit(val,value);mem(false,width,val,io,lane);
        if(width===2)ctl[timer]=(value>>>16)&0x47;
        else if(lane===2)ctl[timer]=value&0x47;
        for(const [j,[size,offset]] of reads.entries()){
            mem(true,size,val,io,offset);mem(false,j===3?2:1,val,out,j*4);
        }
        result.push([ctl[timer],0,ctl[timer],ctl[timer]<<16]);
        branch(begin+step);
        assert.ok(pc<begin+0x90&&pool<=begin+step);
    }
    pc=entry+cases.length*step;pool=(pc+0x30+3)&~3;
    lit(out,sink+cases.length*reads.length*4);lit(val,mark^1);if(thumb)op(0x2701);
    op(thumb?0x4078|val:0xe2200001|(val<<16)|(val<<12));mem(false,2,val,out,0);
    op(thumb?0x2000|(val<<8):0xe3a00000|(val<<12));
    op(thumb?0xdf03:0xef030000);branch(pc);
    return {rom,result};
}
const probe=`package com.gba2apk.game;
final class TimerControlLanes {
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge still present");
        Game g=new Game(new byte[0]);
        g.stepLogicFrame(20000);
        for(int i=0;i<${cases.length*reads.length+1};i++)System.out.printf("%08x ",g.rw(0x02000400+i*4));
        // Stale backing from an older/injected checkpoint is not readable.
        for(int i=0;i<4;i++){
            int c=0x102+4*i;
            g.io[c]=(byte)0xff;g.io[c+1]=(byte)0xff;
            if(g.rb(0x04000000+c)!=0xc7||g.rb(0x04000001+c)!=0||g.rh(0x04000000+c)!=0xc7)
                throw new AssertionError("reserved timer bits exposed");
            g.io[c]=0;
            g.io[c+1]=0;
        }
        // Only Timer1+ honor count-up. Directly advance a WRAM-free time
        // quantum: Timer0 moves under its own clock, while Timer1 waits for
        // Timer0 overflow (which does not occur in the first two clocks).
        g.wh(0x04000100,0x100);
        g.wh(0x04000104,0x200);
        g.wh(0x04000102,0x84);
        g.wh(0x04000106,0x84);
        java.lang.reflect.Method advance=Game.class.getDeclaredMethod("advanceDevices",int.class,int[].class,int.class);
        advance.setAccessible(true);
        advance.invoke(g,2,null,0);
        if(g.rh(0x04000100)!=0x102||g.rh(0x04000104)!=0x200)
            throw new AssertionError("Timer0 incorrectly cascaded or Timer1 incorrectly clocked");

    }
}`;
const python=String.raw`
from pathlib import Path
import runpy,struct,sys
capture=runpy.run_path(sys.argv[1])["snapshot"]
state=capture(Path(sys.argv[2]),Path(sys.argv[3]).read_bytes())
count=int(sys.argv[4])
marker=struct.pack("<I",0x6ca58e91)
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
    const p=path.join(tmp,"TimerControlLanes.java");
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
            "--java-dir",gen,"--no-cartridge"]);
        fs.unlinkSync(cart);
        run(java,["-XX:-UsePerfData","-Xmx320m","-XX:ActiveProcessorCount=1",
            "-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8","-d",classes,
            ...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),p]);
        const actual=decode(run(java,["-XX:-UsePerfData","-Xmx120m","-cp",classes,
            "com.gba2apk.game.TimerControlLanes"]));
        for(const [i,expected] of f.result.entries())
            assert.deepEqual(actual[i],expected,`${label} write #${i}: ${cases[i]}`);
    }
    console.log("PASS 112 timer guest writes, 448 readback observations, plus Timer0 ordinary vs Timer1 cascade and stale reserved-bit guards.");
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
