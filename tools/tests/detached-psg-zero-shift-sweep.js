"use strict";
// Real detached ARM/Thumb guests exercise square-channel sweep overflow
// and later direction changes without modifying other voices.
// Stock mGBA 26b7884: _updateSweep and GBA SOUND1CNT wrappers.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."), java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
if(!oracle||process.argv.length!==3)
    throw Error("usage: node detached-psg-zero-shift-sweep.js trusted-mGBA-libretro.so");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-psg-zero-shift-sweep-"));
const base=0x08000000,sink=0x02000940,mark=0x345ecb91;
// Sweep bits, frequency, then status at trigger, after the wait, and after
// clearing the direction bit (when the final expectation is present).
const ordinaryCases=[
    [0x10,1023,0x83,0x83],[0x10,1024,0x83,0x82],
    [0x20,2047,0x83,0x82],[0x18,2047,0x83,0x83],
    [0x00,2047,0x83,0x83],[0x01,1500,0x82,0x82],
    // Timed decreasing shift-zero must record that a subtraction ran;
    // switching direction then disables channel 1 without touching 2.
    [0x18,512,0x83,0x83,0x82],[0x28,1023,0x83,0x83,0x82],
    // At pace seven this bounded observation precedes the first step.
    [0x78,1500,0x83,0x83,0x83],
    // Pace zero never performs the shift-zero subtraction.
    [0x08,1023,0x83,0x83,0x83],
    // Nonzero shift records the initial calculation even with pace zero.
    [0x09,1023,0x83,0x83,0x82],
];
// A further subtracting parameter write retires the earlier sweep
// calculation without restarting the voice. The same direction switch
// must still stop channel 1 when there is no intervening write.
const rewriteCases=[
    [0x18,512,0x83,0x83,0x83,0x29],
    [0x19,832,0x83,0x83,0x83,0x3a],
    [0x18,512,0x83,0x83,0x82],
    [0x19,832,0x83,0x83,0x82],
];
const cases=process.env.SWEEP_REWRITE_ONLY==="1"?rewriteCases:
    [...ordinaryCases,...rewriteCases];
const observations=6;
function run(cmd,args){
    const p=spawnSync(cmd,args,{cwd:root,encoding:"utf8",timeout:65000});
    if(p.error)throw p.error;
    assert.equal(p.status,0,p.stdout+p.stderr);return p.stdout.trim();
}
function fixture(thumb,layout,test){
    const rom=Buffer.alloc(0x8000), boot=layout?0x1c0:0xc0,
        entry=layout?(thumb?0x512:0x510):0x400;
    const [io,val,out]=layout?[7,6,5]:[5,6,4];
    const w=(at,v)=>rom.writeUInt32LE(v>>>0,at);
    let pc=entry,pool=(entry+0x223)&~3;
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
    function store(offset,width,v){
        lit(io,0x04000000+offset);lit(val,v);mem(false,width,val,io,0);
    }
    function capture(index,offset){
        lit(io,0x04000000+offset);mem(true,1,val,io,0);
        mem(false,2,val,out,index*4);
    }
    function untilLine(y){
        lit(io,0x04000006);
        const again=pc;
        mem(true,1,val,io,0);
        op(thumb?0x2800|(val<<8)|y:0xe3500000|(val<<16)|y);
        op(thumb?0xd100|(((again-pc-4)>>1)&255):0x1a000000|(((again-pc-8)>>2)&0xffffff));
    }
    const [sweep,frequency,initial,settled,switched=settled,rewrite]=test;
    lit(out,sink);
    store(0x84,1,0x80);
    store(0x82,1,2);
    if(layout)store(0x60,2,(0xf080<<16)|sweep);
    else {store(0x60,0,sweep);store(0x62,1,0xf080);}
    store(0x68,1,0xf080);store(0x6c,1,0x8100);
    store(0x64,1,0x8000|frequency);
    capture(0,0x84);
    // Observe an eventual status, not its exact cycle or waveform.
    untilLine(160);untilLine(0);untilLine(160);untilLine(0);untilLine(160);
    capture(1,0x84);
    capture(2,0x60);capture(3,0x64);capture(4,0x82);
    if(rewrite!==undefined){
        if(layout) store(0x60,2,(0xf080<<16)|rewrite);
        else store(0x60,1,rewrite);
    }
    if(test.length>=5)store(0x60,0,(rewrite??sweep)&~8);
    capture(5,0x84);
    lit(val,mark);mem(false,2,val,out,observations*4);
    assert.ok(pc<entry+0x220&&pool<=rom.length);
    op(thumb?0x2000|(val<<8):0xe3a00000|(val<<12));
    op(thumb?0xdf03:0xef030000);branch(pc);
    return {rom,expected:[initial,settled,sweep,0,2,switched]};
}
const probe=`package com.gba2apk.game;
final class PsgZeroShiftSweep {
    public static void main(String[] args) {
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE||g.rom.length!=0)throw new AssertionError("not detached");
        for(int i=0;i<8&&g.rw(0x02000940+${observations*4})!=${mark};i++)
            g.stepLogicFrame(200000);
        for(int i=0;i<${observations+1};i++)System.out.printf("%08x ",g.rw(0x02000940+i*4));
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

    const p=path.join(tmp,"PsgZeroShiftSweep.java");
    fs.writeFileSync(p,probe);
    for(const layout of [0,1])for(const thumb of [false,true])for(const test of cases){
        const d=fs.mkdtempSync(path.join(tmp,"guest-")),cart=path.join(d,"guest.gba"),
            gen=path.join(d,"generated"), classes=path.join(d,"classes"),f=fixture(thumb,layout,test);
        const label=`${thumb?"Thumb":"ARM"} layout=${layout} sweep/freq=${test.slice(0,2)} rewrite=${test[5]??"none"}`;
        fs.mkdirSync(classes);fs.writeFileSync(cart,f.rom);
        {
            const reference=run("python3",["-c",python,"tools/tests/dma-writeonly-openbus-oracle.py",
                oracle,cart,String(observations)]);
            assert.deepEqual(decode(reference),f.expected,"mGBA "+label);
            console.log("mGBA matches: "+label);
        }
        run(process.execPath,["tools/recompiler.js",cart,"320","--profile","tools/profile-empty.json",
            "--java-dir",gen,"--no-cartridge","--audit",path.join(d,"report.json")]);
        fs.unlinkSync(cart);
        run(java,["-XX:-UsePerfData","-Xmx320m","-XX:ActiveProcessorCount=1",
            "-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8","-d",classes,
            ...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),p]);
        const actual=decode(run(java,["-XX:-UsePerfData","-Xmx120m","-cp",classes,
            "com.gba2apk.game.PsgZeroShiftSweep"]));
        assert.deepEqual(actual,f.expected,label);
    }
    console.log(`PASS ${cases.length*4} ARM/Thumb sweep scenarios, ${cases.length*4*observations} readbacks with overflow boundary, direction change, parameter rewrite, and independent voice.`);
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
