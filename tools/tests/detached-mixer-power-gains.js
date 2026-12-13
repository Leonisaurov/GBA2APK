"use strict";
// Real detached ARM/Thumb guests exercise mixer gain latches across master-power writes.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."), java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
if(process.argv.length>3)throw Error("usage: node detached-mixer-power-gains.js [trusted-mGBA-libretro.so]");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-mixer-power-"));
const base=0x08000000,sink=0x02000940,mark=0x345ecb91;
// Stock mGBA 26b7884 src/gba/audio.c GBAAudioWriteSOUNDCNT_X:
// off writes scrub the low gain nibble, not routes or timer selection.
const LO=0x80,MIX=0x82,POWER=0x84,BIAS=0x88,observations=7;
const cases=[
    [MIX,1,0x330b],[POWER,1,0x0000],[MIX,0,0xf9],[POWER+1,0,0x8b],
    [MIX,1,0x6177],[POWER,0,0x80],[POWER+1,0,0xc7],[POWER,1,0x0080],
    [LO,1,0x5567],[MIX+1,0,0x27],[POWER,0,0x00],[POWER,0,0x80],
    [MIX,1,0x713f],[POWER,2,0xabcd0080],[POWER,2,0xff670000],
    [LO,2,0x2307ffff],[POWER,1,0x8080],[LO,2,0x55095274],
    [MIX+1,0,0x3d],[POWER,0,0x7f],[MIX,0,0x0f],[POWER,0,0x80],
    [POWER+1,0,0],[POWER,2,0x724f0000],[MIX,1,0x1304],[POWER+1,0,0x14],
];
function run(cmd,args){
    const p=spawnSync(cmd,args,{cwd:root,encoding:"utf8",timeout:65000});
    if(p.error)throw p.error;
    assert.equal(p.status,0,p.stdout+p.stderr);return p.stdout.trim();
}
function fixture(thumb,layout){
    const rom=Buffer.alloc(0x8000), boot=layout?0x1c0:0xc0,
        entry=layout?(thumb?0x512:0x510):0x400, step=0x100;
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
    const result=[];
    let power=0, mix=0, lo=0;
    for(const [i,[address,width,value]] of cases.entries()){
        const begin=entry+i*step;
        pc=begin;pool=(begin+0xa0+3)&~3;
        lit(out,sink+i*observations*4);
        function storeReg(reg,size,v){
            lit(io,0x04000000+reg);lit(val,v);mem(false,size,val,io,0);
        }
        if(i===0)storeReg(BIAS,1,0x4300);
        storeReg(address,width,value);
        const half=address&~1;
        const old=half===POWER?power:half===LO?lo:mix;
        const written=width!==0?value&65535:(address&1)?(old&255)|(value<<8):(old&0xff00)|value;
        if(half===POWER){power=written&0x80;if(!power){mix&=0xff00;lo=0;}}
        else if(half===LO){
            if(power)lo=written&0xff77;
            if(width===2)mix=(value>>>16)&0x770f;
        }else mix=written&0x770f;
        const reads=[[0,MIX],[0,MIX+1],[1,MIX],[2,LO],[2,POWER],[1,LO],[1,BIAS]];
        for(const [j,[size,offset]] of reads.entries()){
            lit(io,0x04000000+offset);mem(true,size,val,io,0);mem(false,2,val,out,j*4);
        }
        result.push([mix&255,mix>>>8,mix,((mix<<16)|lo)>>>0,power,lo,0x4300]);
        branch(begin+step);
        assert.ok(pc<begin+0xa0&&pool<=begin+step);
    }
    pc=entry+cases.length*step;pool=(pc+0x30+3)&~3;
    lit(out,sink+cases.length*observations*4);lit(val,mark);mem(false,2,val,out,0);
    op(thumb?0x2000|(val<<8):0xe3a00000|(val<<12));
    op(thumb?0xdf03:0xef030000);branch(pc);
    return {rom,result};
}
const probe=`package com.gba2apk.game;
final class MixerPowerGains {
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
    const p=path.join(tmp,"MixerPowerGains.java");
    fs.writeFileSync(p,probe);
    for(const layout of [0,1])for(const thumb of [false,true]){
        const d=fs.mkdtempSync(path.join(tmp,"guest-")),cart=path.join(d,"guest.gba"),
            gen=path.join(d,"generated"), classes=path.join(d,"classes"),f=fixture(thumb,layout);
        const label=`${thumb?"Thumb":"ARM"} layout=${layout}`;
        fs.mkdirSync(classes);fs.writeFileSync(cart,f.rom);
        if(oracle){
            const reference=run("python3",["-c",python,"tools/tests/dma-writeonly-openbus-oracle.py",
                oracle,cart,String(cases.length*observations)]);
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
            "com.gba2apk.game.MixerPowerGains"]));
        for(const [i,expected] of f.result.entries())
            assert.deepEqual(actual[i],expected,`${label} write #${i}: ${JSON.stringify(cases[i])}`);
    }
    console.log(`PASS ${cases.length*4} mixer power/gain sequences, ${cases.length*observations*4} observations, power transition, gain rewrite, and preserved control lanes.`);
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
