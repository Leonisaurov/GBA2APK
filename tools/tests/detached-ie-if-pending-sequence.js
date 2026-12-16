"use strict";
// Real detached ARM/Thumb guests exercise IE reserved bits and adjacent pending IF at all guest bus widths.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."), java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
if(!oracle||process.argv.length!==3)throw Error("usage: node detached-ie-if-pending-sequence.js trusted-mGBA-libretro.so");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-ie-reserved-"));
const base=0x08000000,sink=0x02000940,mark=0x345ecb91;
// A chronological sequence retains pending serial IF until an explicit word acknowledgment.
const IE=0x200, IF=0x202, IME=0x208;
const cases=[[2,0,0xffff],[1,0,0x8061],[0,1,0x41],[0,1,0xd3],
    [0,1,0xff],[0,0,0xfe],[1,0,0xd7e3],[2,0,0xcafe],
    [0,1,0x00],[1,0,0xb185],[2,0,0xc001],[1,0,0],
    [2,0,0x007fc321],[2,0,0x00800021],[0,1,0xc4]];
const observations=9;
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
    const result=[],stock=[];

    let ie=0,stockIe=0,pending=0x80;
    for(const [i,[width,lane,value]] of cases.entries()){
        const begin=entry+i*step;
        pc=begin;pool=(begin+0x150+3)&~3;
        lit(out,sink+i*observations*4);
        function store(offset,size,value){lit(io,0x04000000+offset);lit(val,value);mem(false,size,val,io,0);}
        if(i===0){
            ie=layout?0x2080:0x2180;
            stockIe=ie;store(IE,1,ie);store(0x134,1,0);store(0x128,1,0x4081);
        }
        store(IE+lane,width,value);
        if(width!==0)ie=value&0x3fff;
        else if(lane===1)ie=(ie&0xff)|((value&0x3f)<<8);
        else ie=(ie&0x3f00)|(value&0xff);
        if(width!==0)stockIe=value&0xffff;
        else if(lane===1)stockIe=(stockIe&0xff)|((value&0xff)<<8);
        else stockIe=(stockIe&0xff00)|(value&0xff);
        const reads=[[0,IE],[0,IE+1],[0,IF],[0,IF+1],[1,IE],[1,IF],[2,IE],[1,IME],[1,0x204]];
        for(const [j,[size,offset]] of reads.entries()){
            lit(io,0x04000000+offset);
            mem(true,size,val,io,0);mem(false,2,val,out,j*4);
        }
        if(width===2)pending&=~(value>>>16);
        function model(v){return [v&255,v>>>8,pending,0,v,pending,(pending<<16)|v,0,0];}
        result.push(model(ie));stock.push(model(stockIe));
        branch(begin+step);
        assert.ok(pc<begin+0x150&&pool<=begin+step);
    }
    pc=entry+cases.length*step;pool=(pc+0x30+3)&~3;
    lit(out,sink+cases.length*observations*4);lit(val,mark);mem(false,2,val,out,0);
    op(thumb?0x2000|(val<<8):0xe3a00000|(val<<12));
    op(thumb?0xdf03:0xef030000);branch(pc);
    return {rom,result,stock};
}
const probe=`package com.gba2apk.game;
final class IeReservedLanes {
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge still present");
        Game g=new Game(new byte[0]);
        g.stepLogicFrame(20000);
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
    let stockDifferences=0;
    const p=path.join(tmp,"IeReservedLanes.java");
    fs.writeFileSync(p,probe);
    for(const layout of [0,1])for(const thumb of [false,true]){
        const d=fs.mkdtempSync(path.join(tmp,"guest-")),cart=path.join(d,"guest.gba"),
            gen=path.join(d,"generated"), classes=path.join(d,"classes"),f=fixture(thumb,layout);
        const label=`${thumb?"Thumb":"ARM"} layout=${layout}`;
        fs.mkdirSync(classes);fs.writeFileSync(cart,f.rom);
        if(oracle){
            const reference=run("python3",["-c",python,"tools/tests/dma-writeonly-openbus-oracle.py",
                oracle,cart,String(cases.length*observations)]);
            assert.deepEqual(decode(reference),f.stock,"mGBA "+label);
            for(const [i,row] of f.stock.entries()){
                const changed=row.flatMap((n,j)=>n===f.result[i][j]?[]:[j]);
                if(changed.length){
                    assert.deepEqual(changed,[1,4,6],"only reserved IE bits differ");
                    stockDifferences++;
                }
            }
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
            "com.gba2apk.game.IeReservedLanes"]));
        for(const [i,expected] of f.result.entries())
            assert.deepEqual(actual[i],expected,`${label} read #${i}: ${JSON.stringify(cases[i])}`);
    }
    assert.equal(stockDifferences,48);
    console.log(`PASS ${cases.length*4} IE reserved-bit sequences, ${cases.length*observations*4} observations; IME, WAITCNT and pending serial IF match; pinned stock retains reserved bits across ${stockDifferences} sequences.`);
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
