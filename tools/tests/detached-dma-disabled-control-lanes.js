"use strict";
// Real detached ARM/Thumb guests exercise disabled DMA CNT_L/CNT_H lane readback on all four channels; not execution or timing.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."), java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
if(!oracle||process.argv.length>3)throw Error("usage: node detached-dma-disabled-control-lanes.js trusted-mGBA-libretro.so");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-dma-disabled-control-"));
const base=0x08000000,sink=0x02000940,mark=0x345ecb91;
// Never set bit 15. The low count half is write-only; bit 11 (DRQ)
// survives only on DMA3. Reserved lanes must stay masked across merges.
const cases=[], observations=8;
for(let channel=0;channel<4;channel++)
    for(const op of [[null,0,0],[2,0,0x7fffffff],[0,2,0],[0,3,0x08],
                     [1,2,0x07ff],[0,2,0xff],[0,0,0xff],[0,1,0xff],
                     [1,0,0xffff],[0,3,0x77],[2,0,0x08200123],[1,2,((channel+1)<<5)|0x0800]])
        cases.push([channel,...op]);

function run(cmd,args){
    const p=spawnSync(cmd,args,{cwd:root,encoding:"utf8",timeout:65000});
    if(p.error)throw p.error;
    assert.equal(p.status,0,p.stdout+p.stderr);return p.stdout.trim();
}
function fixture(thumb,layout){
    const rom=Buffer.alloc(0x10000), boot=layout?0x1c0:0xc0,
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
    const regsByChannel=[0,0,0,0];
    for(const [i,[channel,width,lane,valBits]] of cases.entries()){
        const begin=entry+i*step;
        pc=begin;pool=(begin+0xa0+3)&~3;
        lit(out,sink+i*observations*4);
        function storeReg(address,size,value){
            lit(io,0x04000000+address);lit(val,value);mem(false,size,val,io,0);
        }
        const start=0xb8+channel*12, shift=lane*8;
        if(width!==null){
            storeReg(start+lane,width,valBits);
            const mask=width===2?0xffffffff:width===1?0xffff:0xff;
            const old=regsByChannel[channel]<<16;
            const merged=(old&~(mask<<shift))|((valBits&mask)<<shift);
            regsByChannel[channel]=(merged>>>16)&(channel===3?0x7fe0:0x77e0);
        }
        const high=regsByChannel[channel];
        const peer=(channel+3)%4;
        const reads=[[0,0],[0,1],[0,2],[0,3],[1,0],[1,2],[2,0],[1,2+(peer-channel)*12]];
        for(const [j,[size,offset]] of reads.entries()){
            lit(io,0x04000000+start+offset);mem(true,size,val,io,0);mem(false,2,val,out,j*4);
        }
        result.push([0,0,high&255,high>>>8,0,high,high<<16,regsByChannel[peer]]);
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
final class DmaDisabledControlLanes {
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
    const p=path.join(tmp,"DmaDisabledControlLanes.java");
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
        const audit=JSON.parse(fs.readFileSync(path.join(d,"report.json"),"utf8"));
        assert.equal(audit.findings.missingStaticEdges,0);
        assert.equal(audit.findings.unloweredSites,0);
        assert.equal(audit.budgetReached,false);
        fs.unlinkSync(cart);
        run(java,["-XX:-UsePerfData","-Xmx320m","-XX:ActiveProcessorCount=1",
            "-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8","-d",classes,
            ...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),p]);
        const actual=decode(run(java,["-XX:-UsePerfData","-Xmx120m","-cp",classes,
            "com.gba2apk.game.DmaDisabledControlLanes"]));
        for(const [i,expected] of f.result.entries())
            assert.deepEqual(actual[i],expected,`${label} write #${i}: ${JSON.stringify(cases[i])}`);
    }
    console.log(`PASS ${cases.length*4} disabled DMA CNT sequences, ${cases.length*observations*4} observations against mGBA and the mask model.`);
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
