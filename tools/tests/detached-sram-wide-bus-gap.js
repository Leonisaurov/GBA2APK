"use strict";
// Real detached ARM/Thumb guests compare stock and translated SRAM bus lanes.
// STRB and wide reads are checked for parity; STRH/STR gaps are distinguished.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."), java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
if(!oracle||process.argv.length!==3)
    throw Error("usage: node detached-sram-wide-bus-gap.js trusted-mGBA-libretro.so");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-sram-wide-bus-"));
const base=0x08000000,sink=0x02000940,mark=0x345ecb91;
// Keep SRAM32 capacity fixed across engines so no bank-size difference is
// counted as a width difference. Wide stores are explicit diagnostic cases;
// the stock policy below is an mGBA witness, not a hardware recommendation.
const cases=[];
for(const region of [0xe,0xf])for(const size of [0,1,2])for(let lane=0;lane<4;lane++)
    cases.push({region,size,lane});
const observations=14;
function run(cmd,args){
    const p=spawnSync(cmd,args,{cwd:root,encoding:"utf8",timeout:65000});
    if(p.error)throw p.error;
    assert.equal(p.status,0,p.stdout+p.stderr);return p.stdout.trim();
}
function fixture(thumb,layout){
    const rom=Buffer.alloc(0x8000), boot=layout?0x1c0:0xc0,
        entry=layout?(thumb?0x512:0x510):0x400, step=0x180;
    const regs=layout?[6,3,4]:[0,1,2], [io,val,out]=regs;
    const w=(at,v)=>rom.writeUInt32LE(v>>>0,at);
    let pc=entry,pool=entry+0x110;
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
    rom.write("SRAM_V113",0x7000,"ascii");
    const stock=[],detached=[];
    for(const [i,{region,size,lane}] of cases.entries()){
        const begin=entry+i*step;
        pc=begin;pool=(begin+0x110+3)&~3;
        // One independent word per case, surrounded by two guard bytes.
        const addr=(region<<24)+(layout?0x7e00:0x400)+i*8;
        const alias=(region===0xe?0xf:0xe)<<24;
        lit(out,sink+i*observations*4);
        lit(io,addr-1);
        const before=[0x2d,0x41,0x52,0x63,0x74,0xb9].map(v=>v^layout);
        for(const [j,byte] of before.entries()){lit(val,byte);mem(false,0,val,io,j);}
        lit(io,addr+lane);
        const payload=0xcb8e3f16^layout;
        lit(val,payload);mem(false,size,val,io,0);

        const native=before.slice(),java=before.slice();
        const width=1<<size;
        if(lane%width===0)for(let k=0;k<width;k++)native[1+lane+k]=payload&255;
        java[1+lane]=payload>>>(8*(lane%width))&255;
        const expected=bytes=>[
            ...bytes,
            bytes[1],bytes[2],bytes[3],bytes[4],
            (bytes[1]*0x101)>>>0,((bytes[2]<<24)|bytes[2])>>>0,
            (bytes[3]*0x01010101)>>>0,(bytes[4]*0x01010101)>>>0,
        ];
        // Normal byte observations plus alternate aperture and wide reads.
        lit(io,addr-1);
        for(let j=0;j<6;j++){mem(true,0,val,io,j);mem(false,2,val,out,j*4);}
        lit(io,alias|(addr&0xffff)|0x8000);
        for(let j=0;j<4;j++){mem(true,0,val,io,j);mem(false,2,val,out,(j+6)*4);}
        mem(true,1,val,io,0);mem(false,2,val,out,40);
        lit(io,(alias|(addr&0xffff)|0x8000)+1);
        mem(true,1,val,io,0);mem(false,2,val,out,44);
        lit(io,addr+2);
        mem(true,2,val,io,0);mem(false,2,val,out,48);
        lit(io,addr+3);
        mem(true,2,val,io,0);mem(false,2,val,out,52);
        stock.push(expected(native));detached.push(expected(java));
        branch(begin+step);
        assert.ok(pc<begin+0x110&&pool<=begin+step);
    }
    pc=entry+cases.length*step;pool=(pc+0x30+3)&~3;
    lit(out,sink+cases.length*observations*4);lit(val,mark);mem(false,2,val,out,0);
    op(thumb?0x2000|(val<<8):0xe3a00000|(val<<12));
    op(thumb?0xdf03:0xef030000);branch(pc);
    return {rom,stock,detached};
}
const probe=`package com.gba2apk.game;
final class SramWideBusGap {
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE||Program.SAVE_KIND!=4)throw new AssertionError("not detached SRAM32");
        Game g=new Game(new byte[0]);
        g.stepLogicFrame(50000);
        if(g.save().length!=32768)throw new AssertionError("wrong capacity");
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
    let contrasts=0, differentCases=0;
    const p=path.join(tmp,"SramWideBusGap.java");
    fs.writeFileSync(p,probe);
    for(const layout of [0,1])for(const thumb of [false,true]){
        const d=fs.mkdtempSync(path.join(tmp,"guest-")),cart=path.join(d,"guest.gba"),
            gen=path.join(d,"generated"), classes=path.join(d,"classes"),f=fixture(thumb,layout);
        const label=`${thumb?"Thumb":"ARM"} layout=${layout}`;
        fs.mkdirSync(classes);fs.writeFileSync(cart,f.rom);
        const reference=run("python3",["-c",python,"tools/tests/dma-writeonly-openbus-oracle.py",
            oracle,cart,String(cases.length*observations)]);
        const native=decode(reference);
        assert.deepEqual(native,f.stock,"pinned mGBA "+label);
        run(process.execPath,["tools/recompiler.js",cart,"320","--profile","tools/profile-empty.json",
            "--java-dir",gen,"--no-cartridge","--audit",path.join(d,"report.json"),"--sram32"]);
        const media=JSON.parse(fs.readFileSync(path.join(d,"report.json"),"utf8")).saveMedia;
        assert.equal(media.detachedSaveKind,4);assert.equal(media.explicitSramBytes,32768);
        fs.unlinkSync(cart);
        run(java,["-XX:-UsePerfData","-Xmx256m","-XX:ActiveProcessorCount=1",
            "-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8","-d",classes,
            ...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),p]);
        const actual=decode(run(java,["-XX:-UsePerfData","-Xmx100m","-cp",classes,
            "com.gba2apk.game.SramWideBusGap"]));
        for(const [i,expected] of f.detached.entries()){
            assert.deepEqual(actual[i],expected,`${label} write #${i}: ${JSON.stringify(cases[i])}`);
            const differences=actual[i].filter((value,j)=>native[i][j]!==value).length;
            assert.equal(differences>0,cases[i].size>0,"only wide stores may diverge");
            if(differences) differentCases++;
            contrasts+=differences;
        }
        fs.rmSync(d,{recursive:true,force:true});
    }
    assert.equal(differentCases,64);assert.equal(contrasts,240);
    console.log(`PASS 96 detached ARM/Thumb SRAM32 bus cases: 32 byte-write cases agree, ${differentCases} wide-store cases differ as modeled (${contrasts} observations). Wide-store behavior is diagnostic only.`);
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
