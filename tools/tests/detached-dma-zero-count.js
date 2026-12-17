"use strict";
// Original ARM/Thumb guests expose the programmed DMA count mask and zero-count expansion.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."), java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
const javac=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/javac"):"javac";
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
if(!oracle||process.argv.length!==3)throw Error("usage: node detached-dma-zero-count.js trusted-mGBA-libretro.so");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-dma-zero-count-"));
const base=0x08000000,sink=0x02000940,mark=0x345ecb91;
// Fixed destination exposes the last transferred beat. Distinct values
// immediately before and after it distinguish short and long transfers even
// when DMA3's word transfer crosses the physical EWRAM mirror boundary.
const cases=[];
for(const channel of [0,1,2,3])for(const width of [1,2])
    for(const count of [0,1,3,0x4000])
        cases.push({channel,width,count});
const observations=8;
const mutated=cases.findIndex(c=>c.channel===3&&c.width===2&&c.count===0);
function run(cmd,args){
    const p=spawnSync(cmd,args,{cwd:root,encoding:"utf8",timeout:65000});
    if(p.error)throw p.error;
    assert.equal(p.status,0,p.stdout+p.stderr);return p.stdout.trim();
}
function fixture(thumb,layout,mutant=false){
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
    rom.write("DMA ZERO    ",0xa0);rom.write("TSTA",0xac);

    for(const [i,{channel,width,count:rawCount}] of cases.entries()){
        const begin=entry+i*step;
        pc=begin;pool=(begin+0x230+3)&~3;
        lit(out,sink+i*observations*4);
        function store(address,size,value){lit(io,address);lit(val,value);mem(false,size,val,io,0);}
        function capture(j,address,size){
            lit(io,address);mem(true,size,val,io,0);mem(false,2,val,out,j*4);
        }
        const source=layout?0x02032000:0x02012000,unit=1<<width,
            dstWord=layout?0x03002c00:0x03000300,dest=dstWord+(layout&&width===1?2:0),
            mmio=0x040000b0+12*channel;
        const limit=channel===3?65536:16384;
        const count=(rawCount&(limit-1))||limit;
        const physical=beat=>0x02000000|((source+unit*beat)&0x3ffff);
        const widthMask=width===1?0xffff:0xffffffff;
        const value=(i,j)=>((0x70416920^Math.imul(i+1,0x123071)^Math.imul(j+1,0x15bd8081))&widthMask)>>>0;
        const memory=new Map();
        [0,Math.max(0,count-2),count-1,count].forEach((beat,j)=>memory.set(physical(beat),value(i,j)));
        for(const [address,v] of memory)store(address,width,v);
        const before=(0x33baa48d^Math.imul(i,0x50321))>>>0;
        store(dstWord-4,2,0x96abed33);store(dstWord,2,before);store(dstWord+4,2,0x51f20acf);
        store(0x04000202,1,0x3fff);
        store(mmio,2,source);store(mmio+4,2,dest);
        const ctl=0xc040|(width===2?0x400:0); // IRQ, immediate, increment source, fixed destination
        store(mmio+8,2,((ctl<<16)|(i===mutated&&mutant?1:rawCount))>>>0);
        capture(0,dstWord,2);capture(1,dstWord-4,2);capture(2,dstWord+4,2);
        capture(3,physical(0),width);capture(4,physical(count-1),width);
        capture(5,physical(count),width);capture(6,mmio+10,1);capture(7,0x04000202,1);
        const last=memory.get(physical(i===mutated&&mutant?0:count-1));
        const word=width===2?last:layout?((before&0xffff)|(last<<16))>>>0:
            ((before&0xffff0000)|last)>>>0;
        result.push([word,0x96abed33,0x51f20acf,memory.get(physical(0)),memory.get(physical(count-1)),
            memory.get(physical(count)),ctl&0x7fff,1<<(8+channel)]);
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
final class DmaZeroCount {
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge still present");
        Game g=new Game(new byte[0]);
        for(int i=0;i<4 && g.rw(0x02000940+32*8*4)!=0x345ecb91;i++)g.stepLogicFrame(30000);
        for(int i=0;i<${cases.length*observations+1};i++)System.out.printf("%08x ",g.rw(0x02000940+i*4));
    }
}`;
const python=String.raw`
from pathlib import Path
import runpy,struct,sys
capture=runpy.run_path(sys.argv[1])["snapshot"]
state=capture(Path(sys.argv[2]),Path(sys.argv[3]).read_bytes(),frames=32)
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
    const p=path.join(tmp,"DmaZeroCount.java");
    fs.writeFileSync(p,probe);
    for(const [layout,thumb,mutant] of [[0,false,false],[0,true,false],[1,false,false],[1,true,false],[0,false,true]]){
        if(mutant){
            const normal=fixture(thumb,layout),changed=fixture(thumb,layout,true);
            assert.deepEqual(Array.from(normal.rom,(_,i)=>i).filter(i=>normal.rom[i]!==changed.rom[i])
                .map(i=>normal.rom[i]^changed.rom[i]),[1],"one changed literal bit");
            assert.deepEqual(normal.result.flatMap((row,i)=>row.map((v,j)=>v===changed.result[i][j]?null:[i,j]))
                .filter(Boolean),[[mutated,0]],"only terminal word changes");
        }
        const d=fs.mkdtempSync(path.join(tmp,"guest-")),cart=path.join(d,"guest.gba"),
            gen=path.join(d,"generated"), classes=path.join(d,"classes"),f=fixture(thumb,layout,mutant);
        const label=`${thumb?"Thumb":"ARM"} layout=${layout}${mutant?" (count 0→1)":""}`;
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
        run(javac,["-J-XX:-UsePerfData","-J-Xmx320m","-J-XX:ActiveProcessorCount=1",
            "--release","8","-d",classes,
            ...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),p]);
        const actual=decode(run(java,["-XX:-UsePerfData","-Xmx120m","-cp",classes,
            "com.gba2apk.game.DmaZeroCount"]));
        for(const [i,expected] of f.result.entries())
            assert.deepEqual(actual[i],expected,`${label} read #${i}: ${JSON.stringify(cases[i])}`);
    }
    console.log(`PASS ${cases.length*4} immediate DMA count sequences, ${cases.length*observations*4} observations; zero expands to the channel limit, both widths, independent terminal beat and guards, isolated one-bit DMA3 count control.`);
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
