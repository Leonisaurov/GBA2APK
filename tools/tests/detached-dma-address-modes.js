"use strict";
// Real detached ARM/Thumb guests exercise DMA address modes and physical mirrors.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."), java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
if(!oracle||process.argv.length!==3)throw Error("usage: node detached-dma-address-modes.js trusted-mGBA-libretro.so");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-dma-address-modes-"));
const base=0x08000000,sink=0x02000940,mark=0x345ecb91;
// Independent byte model, guest reads canonical physical aliases even
// when source or destination cross a WRAM mirror edge. Exclude prohibited
// source mode 3, cartridge bus, concurrent channels and IRQ CPU timing.
const cases=[];
for(const channel of [0,1,2,3])for(const width of [1,2])
    for(const sourceMode of [0,1,2])for(const destMode of [0,1,2,3])
        cases.push({channel,width,sourceMode,destMode});
const observations=12;
function run(cmd,args){
    const p=spawnSync(cmd,args,{cwd:root,encoding:"utf8",timeout:65000});
    if(p.error)throw p.error;
    assert.equal(p.status,0,p.stdout+p.stderr);return p.stdout.trim();
}
function fixture(thumb,layout){
    const rom=Buffer.alloc(0x20000), boot=layout?0x1c0:0xc0,
        entry=layout?(thumb?0x512:0x510):0x400, step=0x400;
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
    w(boot,0xe321f0df); // Disable CPU IRQ; neighboring KEYCNT is an isolation sentinel.
    if(thumb){w(boot+4,0xe59f0000);w(boot+8,0xe12fff10);w(boot+12,base+entry+1);}
    else w(boot+4,0xea000000|((entry-boot-12)>>2));
    const result=[];
    rom.write("DMA MODES   ",0xa0);rom.write("TSTA",0xac);

    for(const [i,{channel,width,sourceMode,destMode}] of cases.entries()){
        const begin=entry+i*step;
        pc=begin;pool=(begin+0x230+3)&~3;
        lit(out,sink+i*observations*4);
        function store(address,size,value){lit(io,address);lit(val,value);mem(false,size,val,io,0);}
        function capture(j,address,size){
            lit(io,address);mem(true,size,val,io,0);mem(false,2,val,out,j*4);
        }
        const source=layout?0x0300fff8:0x0207fff8,
            dest=layout?0x020bfff8:0x03017ff8,
            mmio=0x040000b0+12*channel, unit=1<<width;
        const canonical=a=>(a>>>24===2?0x02000000|(a&0x3ffff):0x03000000|(a&0x7fff));
        const original=Buffer.alloc(20), before=Buffer.alloc(20);
        for(let j=0;j<5;j++){
            original.writeUInt32LE((0x87cba0ef^Math.imul(i+1,0x307012)^Math.imul(j,0x81118019))>>>0,j*4);
            before.writeUInt32LE((0x66718f13^Math.imul(i+1,0x810931)^Math.imul(j,0x60cf1cc1))>>>0,j*4);
            store(canonical(source+j*4),2,original.readUInt32LE(j*4));
            store(canonical(dest+j*4),2,before.readUInt32LE(j*4));
        }
        store(0x04000202,1,0x3fff); // Isolate this channel's completion request.
        const srcMisalignment=(i+width)&(unit-1),dstMisalignment=unit-1;
        store(mmio,2,source+8+srcMisalignment);store(mmio+4,2,dest+8+dstMisalignment);
        const ctl=0xc000|(width===2?0x400:0)|(sourceMode<<7)|(destMode<<5);
        store(mmio+8,2,(ctl<<16)|3);
        for(let j=0;j<5;j++){
            capture(j,canonical(dest+j*4),2);
            capture(j+5,canonical(source+j*4),2);
        }
        capture(10,mmio+10,1);capture(11,0x04000202,1);
        const expected=Buffer.from(before);
        for(let beat=0;beat<3;beat++){
            const s=8+[unit,-unit,0][sourceMode]*beat;
            const d=8+[unit,-unit,0,unit][destMode]*beat;
            original.copy(expected,d,s,s+unit);
        }
        result.push(Array.from({length:10},(_,j)=>
            (j<5?expected:original).readUInt32LE((j%5)*4)).concat(ctl&0x7fff,1<<(8+channel)));
        branch(begin+step);
        assert.ok(pc<begin+0x230&&pool<=begin+step);
    }
    pc=entry+cases.length*step;pool=(pc+0x30+3)&~3;
    lit(out,sink+cases.length*observations*4);lit(val,mark);mem(false,2,val,out,0);
    op(thumb?0x2000|(val<<8):0xe3a00000|(val<<12));
    op(thumb?0xdf03:0xef030000);branch(pc);
    return {rom,result};
}
const probe=`package com.gba2apk.game;
final class DmaAddressModes {
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge still present");
        Game g=new Game(new byte[0]);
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
    const p=path.join(tmp,"DmaAddressModes.java");
    fs.writeFileSync(p,probe);
    for(const layout of [0,1])for(const thumb of [false,true]){
        const d=fs.mkdtempSync(path.join(tmp,"guest-")),cart=path.join(d,"guest.gba"),
            gen=path.join(d,"generated"), classes=path.join(d,"classes"),f=fixture(thumb,layout);
        const label=`${thumb?"Thumb":"ARM"} layout=${layout}`;
        fs.mkdirSync(classes);fs.writeFileSync(cart,f.rom);
        {
            const reference=run("python3",["-c",python,"tools/tests/dma-writeonly-openbus-oracle.py",
                oracle,cart,String(cases.length*observations)]);
            assert.deepEqual(decode(reference),f.result,"mGBA "+label);
            console.log("mGBA matches: "+label);
        }
        run(process.execPath,["tools/recompiler.js",cart,"512","--profile","tools/profile-empty.json",
            "--java-dir",gen,"--no-cartridge","--audit",path.join(d,"report.json")]);
        fs.unlinkSync(cart);
        run(java,["-XX:-UsePerfData","-Xmx320m","-XX:ActiveProcessorCount=1",
            "-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8","-d",classes,
            ...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),p]);
        const actual=decode(run(java,["-XX:-UsePerfData","-Xmx120m","-cp",classes,
            "com.gba2apk.game.DmaAddressModes"]));
        for(const [i,expected] of f.result.entries())
            assert.deepEqual(actual[i],expected,`${label} read #${i}: ${JSON.stringify(cases[i])}`);
    }
    console.log(`PASS ${cases.length*4} immediate DMA sequences, ${cases.length*observations*4} observations; RAM mirrors, both widths, all legal address modes, independent guard data and completion flags.`);
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
