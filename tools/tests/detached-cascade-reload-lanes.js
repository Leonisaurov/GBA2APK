"use strict";
// Real detached ARM/Thumb guests exercise cascade timer reload ownership.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."), java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
if(!oracle||process.argv.length!==3)throw Error("usage: node detached-cascade-reload-lanes.js trusted-mGBA-libretro.so");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-cascade-reload-"));
const base=0x08000000,sink=0x02000940,mark=0x345ecb91;
// Only timers 1–3 in count-up mode, with their predecessors stopped.
// No hardware cycle model is required. mGBA 26b7884 updates its reload
// latch without writing the live IO word (GBATimerWriteTMCNT_LO), then
// GBAIOWrite8 sources the other byte from that live word. Detached Java
// merges with the prior reload latch instead. Keep the observed distinction
// explicit; this fixture makes no physical partial-write claim.
const cases=[];
for(const timer of [1,2,3])for(const prescale of [0,1,2,3])
    for(const form of ["half","word","byteLow","byteHigh","twoBytes"])
        cases.push({timer,prescale,form});
const observations=9;
function run(cmd,args){
    const p=spawnSync(cmd,args,{cwd:root,encoding:"utf8",timeout:65000});
    if(p.error)throw p.error;
    assert.equal(p.status,0,p.stdout+p.stderr);return p.stdout.trim();
}
function fixture(thumb,layout){
    const rom=Buffer.alloc(0x20000), boot=layout?0x1c0:0xc0,
        entry=layout?(thumb?0x512:0x510):0x400, step=0x2c0;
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
    w(boot,0xe321f0df); // Disable CPU IRQ delivery; IF is captured separately.
    if(thumb){w(boot+4,0xe59f0000);w(boot+8,0xe12fff10);w(boot+12,base+entry+1);}
    else w(boot+4,0xea000000|((entry-boot-12)>>2));
    const result=[],stock=[];
    rom.write("TIMR RELOAD ",0xa0);rom.write("TSTA",0xac);

    for(const [i,{timer,prescale,form}] of cases.entries()){
        const begin=entry+i*step;
        pc=begin;pool=(begin+0x180+3)&~3;
        lit(out,sink+i*observations*4);
        function store(address,size,value){lit(io,address);lit(val,value);mem(false,size,val,io,0);}
        function capture(j,address,size){
            lit(io,address);mem(true,size,val,io,0);mem(false,2,val,out,j*4);
        }
        const mmio=0x04000100+timer*4, ctl=0xc4|prescale, pair=(c,n)=>(c<<16)|n;
        const seed=0x2010+timer*0x401+prescale*0x10+layout;
        const changed=0x7488+timer*0x100+prescale*0x4+layout;
        const lo=0xa3+prescale,hi=0x48+timer, edited=form.startsWith("byte")||form==="twoBytes";
        store(0x04000202,1,0x3fff);
        store(mmio+2,1,0);
        store(mmio,2,pair(ctl,seed));
        capture(0,mmio,2);
        if(form==="word")store(mmio,2,pair(ctl,changed));
        else store(mmio,1,changed);
        capture(1,mmio,2);
        if(form==="byteLow"||form==="twoBytes")store(mmio,0,lo);
        if(form==="byteHigh"||form==="twoBytes")store(mmio+1,0,hi);
        capture(2,mmio,2);
        // A high-byte control write has no valid bits. It must not stop
        // or reload the active cascade timer, including after partial reload.
        store(mmio+3,0,0xff);
        capture(3,mmio,2);
        store(mmio+2,0,ctl&0x7f);
        capture(4,mmio,2);
        store(mmio+2,0,ctl);
        capture(5,mmio,2);
        capture(6,mmio,0);capture(7,mmio+1,0);
        capture(8,0x04000202,1);
        let javaReload=changed,refReload=changed;
        if(form==="byteLow"||form==="twoBytes"){
            javaReload=(javaReload&0xff00)|lo;
            refReload=(seed&0xff00)|lo;
        }
        if(form==="byteHigh"||form==="twoBytes"){
            javaReload=(javaReload&255)|(hi<<8);
            refReload=(seed&255)|(hi<<8);
        }
        assert.equal(javaReload!==refReload,edited);
        function expected(next){
            return [pair(ctl,seed),pair(ctl,seed),pair(ctl,seed),pair(ctl,seed),
                pair(ctl&0x7f,seed),pair(ctl,next),next&255,next>>>8,0];
        }
        result.push(expected(javaReload));stock.push(expected(refReload));
        branch(begin+step);
        assert.ok(pc<begin+0x180&&pool<=begin+step);
    }
    pc=entry+cases.length*step;pool=(pc+0x30+3)&~3;
    lit(out,sink+cases.length*observations*4);lit(val,mark);mem(false,2,val,out,0);
    op(thumb?0x2000|(val<<8):0xe3a00000|(val<<12));
    op(thumb?0xdf03:0xef030000);branch(pc);
    return {rom,result,stock};
}
const probe=`package com.gba2apk.game;
final class CascadeReloadLanes {
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge still present");
        Game g=new Game(new byte[0]);
        if(g.rom.length!=0)throw new AssertionError("retained cartridge");
        g.stepLogicFrame(30000);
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
    const p=path.join(tmp,"CascadeReloadLanes.java");
    fs.writeFileSync(p,probe);
    for(const layout of [0,1])for(const thumb of [false,true]){
        const d=fs.mkdtempSync(path.join(tmp,"guest-")),cart=path.join(d,"guest.gba"),
            gen=path.join(d,"generated"), classes=path.join(d,"classes"),f=fixture(thumb,layout);
        const label=`${thumb?"Thumb":"ARM"} layout=${layout}`;
        fs.mkdirSync(classes);fs.writeFileSync(cart,f.rom);
        {
            const reference=run("python3",["-c",python,"tools/tests/dma-writeonly-openbus-oracle.py",
                oracle,cart,String(cases.length*observations)]);
            assert.deepEqual(decode(reference),f.stock,"mGBA "+label);
            console.log("mGBA matches: "+label);
        }
        run(process.execPath,["tools/recompiler.js",cart,"512","--profile","tools/profile-empty.json",
            "--java-dir",gen,"--no-cartridge","--audit",path.join(d,"report.json")]);
        fs.unlinkSync(cart);
        run(java,["-XX:-UsePerfData","-Xmx320m","-XX:ActiveProcessorCount=1",
            "-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8","-d",classes,
            ...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),p]);
        const actual=decode(run(java,["-XX:-UsePerfData","-Xmx120m","-cp",classes,
            "com.gba2apk.game.CascadeReloadLanes"]));
        for(const [i,expected] of f.result.entries()){
            assert.deepEqual(actual[i],expected,`${label} read #${i}: ${JSON.stringify(cases[i])}`);
            for(let j=0;j<observations;j++)if(actual[i][j]!==f.stock[i][j])contrasts++;
        }
    }
    assert.equal(contrasts,288);
    console.log(`PASS ${cases.length*4} stopped-predecessor timer sequences, ${cases.length*observations*4} observations; full writes and live isolation agree; ${contrasts} reload readbacks intentionally contrast after byte writes.`);
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
