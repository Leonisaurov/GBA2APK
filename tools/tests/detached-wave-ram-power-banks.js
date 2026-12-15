"use strict";
// Detached ARM/Thumb guests test wave bank retention and access across PSG master power edges.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."), java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
if(!oracle||process.argv.length>3)throw Error("usage: node detached-wave-ram-power-banks.js trusted-mGBA-libretro.so");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-wave-power-"));
const base=0x08000000,sink=0x02000940,mark=0x3587c1ab;
// Only aligned full-word writes: the stock host's cross-bank subword
// shadow differs from Java, and is not an oracle for physical silicon.
const cases=[],observations=12;
for(const lastBank of [0,0x40])for(const powerWidth of [0,1,2])
    for(const slot of [0x90,0x94,0x98,0x9c])for(const extraOff of [false,true])
        cases.push({lastBank,powerWidth,slot,extraOff});
function run(cmd,args){
    const p=spawnSync(cmd,args,{cwd:root,encoding:"utf8",timeout:65000});
    if(p.error)throw p.error;
    assert.equal(p.status,0,p.stdout+p.stderr);return p.stdout.trim();
}
function fixture(thumb,layout){
    const rom=Buffer.alloc(0x10000), boot=layout?0x1c0:0xc0,
        entry=layout?(thumb?0x512:0x510):0x400, step=0x300;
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
    const reference=[],wrong=[];
    for(const [i,{lastBank,powerWidth,slot,extraOff}] of cases.entries()){
        const begin=entry+i*step;
        pc=begin;pool=(begin+0x1b0+3)&~3;
        lit(out,sink+i*observations*4);
        function storeReg(address,size,value){
            lit(io,0x04000000+address);lit(val,value);mem(false,size,val,io,0);
        }
        function capture(j,address,size){
            lit(io,0x04000000+address);mem(true,size,val,io,0);mem(false,2,val,out,j*4);
        }
        const bank1=(0x12345678^(i<<11)^layout)>>>0, bank0=(0x879abcde^(i<<11)^layout)>>>0,
            offValue=(0xda21a3e4^(i<<11)^layout)>>>0;
        storeReg(0x84,powerWidth,0x80);
        storeReg(0x70,1,0);storeReg(slot,2,bank1);
        storeReg(0x70,1,0x40);storeReg(slot,2,bank0);
        storeReg(0x70,1,lastBank);
        capture(0,slot,2);
        storeReg(0x84,powerWidth,0);
        capture(1,0x70,1);capture(2,slot,2);
        storeReg(0x70,0,0x40); // ignored while disabled
        capture(3,0x70,0);capture(4,slot,2);
        storeReg(slot,2,offValue);
        if(extraOff)storeReg(0x84,powerWidth,0);
        capture(5,slot,0);capture(6,slot+1,0);
        capture(7,slot+2,1);capture(8,0x84,1);
        storeReg(0x84,powerWidth,0x80);
        capture(9,slot,2);
        storeReg(0x70,1,0x40);
        capture(10,slot,2);capture(11,0x84,1);
        const first=lastBank?bank0:bank1;
        reference.push([first,0,bank1,0,bank1,offValue&255,offValue>>>8&255,offValue>>>16,0,offValue,bank0,0x80]);
        // Mutation: allow the disabled selector write and route its full
        // word write to physical bank 0 instead of bank 1.
        wrong.push([first,0,bank1,0x40,bank0,offValue&255,offValue>>>8&255,offValue>>>16,0,bank1,offValue,0x80]);
        branch(begin+step);
        assert.ok(pc<begin+0x1b0&&pool<=begin+step);
    }
    pc=entry+cases.length*step;pool=(pc+0x30+3)&~3;
    lit(out,sink+cases.length*observations*4);lit(val,mark);mem(false,2,val,out,0);
    op(thumb?0x2000|(val<<8):0xe3a00000|(val<<12));
    op(thumb?0xdf03:0xef030000);branch(pc);
    return {rom,reference,wrong};
}
const probe=`package com.gba2apk.game;
final class WaveRamPowerBanks {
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
marker=struct.pack("<I",0x3587c1ab)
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
    let mutantFailures=0;
    const p=path.join(tmp,"WaveRamPowerBanks.java");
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
            "com.gba2apk.game.WaveRamPowerBanks"]));
        for(const [i,expected] of f.reference.entries()){
            assert.deepEqual(actual[i],expected,`${label} power case #${i}: ${JSON.stringify(cases[i])}`);
            if(actual[i].some((v,j)=>v!==f.wrong[i][j]))mutantFailures++;
        }
    }
    assert.equal(mutantFailures,cases.length*4);
    console.log(`PASS ${cases.length*4} idle wave power/bank sequences, ${cases.length*observations*4} observations; rejected ${mutantFailures} cases of the permissive disabled-bank model.`);
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
