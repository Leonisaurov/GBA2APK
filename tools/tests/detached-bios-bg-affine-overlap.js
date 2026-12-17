"use strict";
// Original ARM/Thumb guests exercise per-record input/output ordering on BgAffineSet.
// Cardinal angles and small signed operands avoid ambiguity from HLE floating point.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."), java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
assert(oracle,"pass trusted stock mGBA libretro core");
if(process.argv.length>3)throw Error("usage: node detached-bios-bg-affine-overlap.js [trusted-mGBA-libretro.so]");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-bg-affine-overlap-"));
const base=0x08000000,sink=0x02001000,mark=0x6d824f17;
const cases=[[0,1,false],[4,1,false],[8,1,true],[12,1,true],
    [0,2,true],[12,2,false],[48,2,false]];
const observations=24;
function run(cmd,args){
    const p=spawnSync(cmd,args,{cwd:root,encoding:"utf8",timeout:65000});
    if(p.error)throw p.error;
    assert.equal(p.status,0,p.stdout+p.stderr);return p.stdout.trim();
}
function fixture(thumb,layout){
    const rom=Buffer.alloc(0x8000), boot=layout?0x1c0:0xc0,
        entry=layout?(thumb?0x512:0x510):0x400, step=0x300;
    const regs=layout?[6,3,4]:[0,1,2], [io,val,out]=regs;
    const w=(at,v)=>rom.writeUInt32LE(v>>>0,at);
    let pc=entry,pool=entry+0x1c0;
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
    w(boot,0xe321f0df); // Disable CPU IRQ for these pure memory effects.
    if(thumb){w(boot+4,0xe59f0000);w(boot+8,0xe12fff10);w(boot+12,base+entry+1);}
    else w(boot+4,0xea000000|((entry-boot-12)>>2));
    const result=[];
    for(const [row,[delta,count,mirror]] of cases.entries()){
        const begin=entry+row*step;
        pc=begin;pool=(begin+0x1c3)&~3;
        const ram=(layout?0x03000000:0x02000000)+0x600,
            mirrorSpan=layout?0x8000:0x40000, outAt=sink+row*observations*4;
        const input=[0x120456, -0x9815, 0x000dfff9, 0xff060100, 0x600000ba,
            -0x111234,0x010203,0xffef000b,0x00feff82,0x700040ef];
        const model=Buffer.alloc(observations*4);
        for(let i=0;i<observations;i++)model.writeUInt32LE((0x9b7135a0+i*0x00010103)>>>0,i*4);
        for(const [i,v] of input.entries())model.writeUInt32LE(v>>>0,8+i*4);
        lit(io,ram-8);
        for(let i=0;i<observations;i++){lit(val,model.readUInt32LE(i*4));mem(false,2,val,io,i*4);}
        // Burst over each 20-byte source record; previous records' output may
        // legitimately affect later inputs, even when the first record aliases.
        for(let i=0;i<count;i++){
            const from=8+i*20,to=8+delta+i*16;
            const x=model.readInt32LE(from),y=model.readInt32LE(from+4),
                cx=model.readInt16LE(from+8),cy=model.readInt16LE(from+10),
                sx=model.readInt16LE(from+12),sy=model.readInt16LE(from+14);
            const q=model.readUInt16LE(from+16)>>>14;
            const [a,b,c,d]=[[sx,0,0,sy],[0,-sx,sy,0],[-sx,0,0,-sy],[0,sx,-sy,0]][q];
            [a,b,c,d].forEach((v,j)=>model.writeInt16LE(v,to+j*2));
            model.writeInt32LE(x-a*cx-b*cy,to+8);
            model.writeInt32LE(y-c*cx-d*cy,to+12);
        }
        lit(0,ram);lit(1,ram+delta+(mirror?mirrorSpan:0));lit(2,count);
        op(thumb?0xdf0e:0xef0e002a);
        lit(io,ram-8);lit(out,outAt);
        for(let i=0;i<observations;i++){mem(true,2,val,io,i*4);mem(false,2,val,out,i*4);}
        result.push(Array.from({length:observations},(_,i)=>model.readUInt32LE(i*4)));
        branch(begin+step);
        assert.ok(pc<begin+0x1c0&&pool<=begin+step);
    }
    pc=entry+cases.length*step;pool=(pc+0x30+3)&~3;
    lit(out,sink+cases.length*observations*4);lit(val,mark);mem(false,2,val,out,0);
    op(thumb?0x2000|(val<<8):0xe3a00000|(val<<12));
    op(thumb?0xdf03:0xef030000);branch(pc);
    return {rom,result};
}
const probe=`package com.gba2apk.game;
final class BgAffineOverlap {
    public static void main(String[] args) {
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE||g.rom.length!=0)throw new AssertionError("cartridge still present");
        g.stepLogicFrame(20000);
        for(int i=0;i<${cases.length*observations+1};i++)System.out.printf("%08x ",g.rw(0x02001000+i*4));
    }
}`;
const python=String.raw`
from pathlib import Path
import runpy,struct,sys
capture=runpy.run_path(sys.argv[1])["snapshot"]
state=capture(Path(sys.argv[2]),Path(sys.argv[3]).read_bytes())
count=int(sys.argv[4])
marker=struct.pack("<I",0x6d824f17)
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
    const p=path.join(tmp,"BgAffineOverlap.java");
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
        run(process.execPath,["tools/recompiler.js",cart,"480","--profile","tools/profile-empty.json",
            "--java-dir",gen,"--no-cartridge","--audit",path.join(d,"audit.json")]);
        const audit=JSON.parse(fs.readFileSync(path.join(d,"audit.json"),"utf8"));
        assert.equal(audit.budgetReached,false,label+" audit budget");
        for(const field of ["missingStaticEdges","unresolvedIndirect","externalDirectEdges","unloweredSites"])
            assert.equal(audit.findings[field],0,label+" audit "+field);
        fs.unlinkSync(cart);
        run(java,["-XX:-UsePerfData","-Xmx320m","-XX:ActiveProcessorCount=1",
            "-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8","-d",classes,
            ...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),p]);
        const actual=decode(run(java,["-XX:-UsePerfData","-Xmx120m","-cp",classes,
            "com.gba2apk.game.BgAffineOverlap"]));
        for(const [i,expected] of f.result.entries())
            assert.deepEqual(actual[i],expected,`${label} write #${i}: ${JSON.stringify(cases[i])}`);
    }
    console.log(`PASS ${cases.length*4} BgAffineSet guest sequences; ${cases.length*observations*4} exact word observations incl. canaries.`);
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
