"use strict";
// Exercise BIOS RegisterRamReset sound-mask behavior in detached ARM/Thumb guests.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."), java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
if(!oracle||process.argv.length>3)throw Error("usage: node detached-bios-sound-reset.js trusted-mGBA-libretro.so");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-bios-sound-reset-"));
const base=0x08000000,sink=0x02000940,mark=0x3587c1ab;
// Only aligned full-word writes: the stock host's cross-bank subword
// shadow differs from Java, and is not an oracle for physical silicon.
const cases=[],observations=12;
for(const flags of [0,0x20,0x40,0x60,0x80,0xc0])for(const powered of [false,true])
    for(const slot of [0x90,0x94,0x98,0x9c])cases.push({flags,powered,slot});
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
    for(const [i,{flags,powered,slot}] of cases.entries()){
        const begin=entry+i*step;
        pc=begin;pool=(begin+0x1b0+3)&~3;
        lit(out,sink+i*observations*4);
        function storeReg(address,size,value){
            lit(io,0x04000000+address);lit(val,value);mem(false,size,val,io,0);
        }
        function capture(j,address,size){
            lit(io,0x04000000+address);mem(true,size,val,io,0);mem(false,2,val,out,j*4);
        }
        const bank1=(0x12345678^(i<<11)^layout)>>>0,bank0=(0x879abcde^(i<<11)^layout)>>>0;
        const reset=(flags&0x40)!==0;
        storeReg(0x84,1,0x80);
        storeReg(0x70,1,0);storeReg(slot,2,bank1);
        storeReg(0x70,1,0x40);storeReg(slot,2,bank0);
        storeReg(0x70,1,0);
        storeReg(0x80,1,0x1177);storeReg(0x82,1,0x3301);storeReg(0x88,1,0x4300);
        storeReg(0x62,1,0xf080);storeReg(0x64,1,0x8500);
        if(!powered)storeReg(0x84,1,0);
        capture(0,0x84,1);capture(1,slot,2);
        op(thumb?0x2000|flags:0xe3a00000|flags);
        op(thumb?0xdf01:0xef010000);
        capture(2,0x84,1);capture(3,0x80,1);capture(4,0x82,1);
        capture(5,0x88,1);capture(6,0x62,1);capture(7,slot,2);
        storeReg(0x84,1,0x80);
        capture(8,slot,2);
        storeReg(0x70,1,0x40);
        capture(9,slot,2);capture(10,slot+2,1);capture(11,0x84,1);
        const status=powered?0x81:0;
        const want=[status,bank1,reset?0:status,!reset&&powered?0x1177:0,
            reset?0:powered?0x3301:0x3300,reset?0x200:0x4300,!reset&&powered?0xf080:0,
            reset?0:bank1,reset?0:bank1,reset?0:bank0,reset?0:bank0>>>16,
            !reset&&powered?0x81:0x80];
        reference.push(want);
        // An incomplete BIOS reset powers down but never erases the physical wave banks.
        wrong.push(reset?want.map((v,j)=>j===7||j===8?bank1:j===9?bank0:j===10?bank0>>>16:v):want);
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
final class BiosSoundReset {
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
    const p=path.join(tmp,"BiosSoundReset.java");
    fs.writeFileSync(p,probe);
    for(const layout of [0,1])for(const thumb of [false,true]){
        const d=fs.mkdtempSync(path.join(tmp,"guest-")),cart=path.join(d,"guest.gba"),
            gen=path.join(d,"generated"), classes=path.join(d,"classes"),f=fixture(thumb,layout);
        const label=`${thumb?"Thumb":"ARM"} layout=${layout}`;
        fs.mkdirSync(classes);fs.writeFileSync(cart,f.rom);
        {
            const reference=run("python3",["-c",python,"tools/tests/dma-writeonly-openbus-oracle.py",
                oracle,cart,String(cases.length*observations)]);
            for(const [i,row] of decode(reference).entries())assert.deepEqual(row,f.reference[i], "mGBA "+label+" case "+i+" "+JSON.stringify(cases[i]));
            console.log("mGBA matches: "+label);
        }
        run(process.execPath,["tools/recompiler.js",cart,"320","--profile","tools/profile-empty.json",
            "--java-dir",gen,"--no-cartridge","--audit",path.join(d,"report.json")]);
        const {findings,budgetReached}=JSON.parse(fs.readFileSync(path.join(d,"report.json"),"utf8"));
        assert.equal(budgetReached,false);
        for(const field of ["missingStaticEdges","unresolvedIndirect","externalDirectEdges","unloweredSites"])
            assert.equal(findings[field],0,label+" audit "+field);
        fs.unlinkSync(cart);
        run(java,["-XX:-UsePerfData","-Xmx320m","-XX:ActiveProcessorCount=1",
            "-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8","-d",classes,
            ...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),p]);
        const actual=decode(run(java,["-XX:-UsePerfData","-Xmx120m","-cp",classes,
            "com.gba2apk.game.BiosSoundReset"]));
        for(const [i,expected] of f.reference.entries()){
            assert.deepEqual(actual[i],expected,`${label} power case #${i}: ${JSON.stringify(cases[i])}`);
            if(actual[i].some((v,j)=>v!==f.wrong[i][j]))mutantFailures++;
        }
    }
    assert.equal(mutantFailures,cases.filter(c=>c.flags&0x40).length*4);
    console.log(`PASS ${cases.length*4} BIOS audio reset sequences, ${cases.length*observations*4} observations; rejected ${mutantFailures} cases of the retained wave-bank model.`);
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
