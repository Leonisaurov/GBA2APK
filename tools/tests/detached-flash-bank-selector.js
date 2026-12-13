"use strict";
// Real detached ARM/Thumb guests exercise cold Flash128 bank select and subsequent programming.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."), java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
if(process.argv.length>3)throw Error("usage: node detached-flash-bank-selector.js [trusted-mGBA-libretro.so]");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-flash-bank-"));
const base=0x08000000,sink=0x02000940,mark=0x345ecb91;
// Bank payload is a byte validated by mGBA 26b7884 savedata.c.
const FLASH=0x0e000000;
const cases=[];
for(const bank of [0,1])for(const [value,selector] of [
    [0,0],[1,0],[2,0],[3,0],[0x80,0],[0xff,0],[0,0x100],[1,0x100],
])cases.push({bank,value,selector});
const observations=4;
const expectedSave=Buffer.alloc(0x20000,0xff);
for(const [i,{bank,value,selector}] of cases.entries()){
    const selected=selector===0&&value<=1?value:bank;
    expectedSave[selected*0x10000+0x4000+4*i]=0x51+i;
}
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
    let pc=entry,pool=entry+0x140;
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
    w(0,0xea000000|((boot-8)>>2));rom[0xb2]=0x96;rom.write("FLASH1M_V103",0x3f00,"ascii");
    w(boot,0xe321f0df); // Disable CPU IRQ; no unrelated asynchronous IRQs.
    if(thumb){w(boot+4,0xe59f0000);w(boot+8,0xe12fff10);w(boot+12,base+entry+1);}
    else w(boot+4,0xea000000|((entry-boot-12)>>2));
    const result=[];
    for(const [i,{bank,value,selector}] of cases.entries()){
        const begin=entry+i*step, at=0x4000+4*i, data=0x51+i;
        pc=begin;pool=(begin+0x140+3)&~3;
        lit(out,sink+i*observations*4);
        function byte(address,v){
            lit(io,FLASH+address);
            op(thumb?0x2000|(val<<8)|v:0xe3a00000|(val<<12)|v);
            mem(false,0,val,io,0);
        }
        function cmd(v){
            byte(0x5555,0xaa);byte(0x2aaa,0x55);byte(0x5555,v);
        }
        function select(b){cmd(0xb0);byte(0,b);}
        select(bank);
        cmd(0xb0);byte(selector,value);
        // Even if invalid, the pending command must consume exactly one
        // byte. A new three-token command must immediately work normally.
        cmd(0xa0);byte(at,data);
        for(const b of [0,1]){
            select(b);
            lit(io,FLASH+at);
            mem(true,0,val,io,0);mem(false,2,val,out,b*8);
            mem(true,0,val,io,1);mem(false,2,val,out,b*8+4);
        }
        const dest=selector===0&&value<=1?value:bank;
        result.push([dest===0?data:255,255,dest===1?data:255,255]);
        branch(begin+step);
        assert.ok(pc<begin+0x140&&pool<=begin+step);
    }
    pc=entry+cases.length*step;pool=(pc+0x30+3)&~3;
    lit(out,sink+cases.length*observations*4);lit(val,mark);mem(false,2,val,out,0);
    op(thumb?0x2000|(val<<8):0xe3a00000|(val<<12));
    op(thumb?0xdf03:0xef030000);branch(pc);
    return {rom,result};
}
const probe=`package com.gba2apk.game;
import java.nio.file.*;
final class FlashBankSelector {
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE||Program.SAVE_KIND!=2)throw new AssertionError("wrong cartridge model");
        Game g=new Game(new byte[0]);
        g.stepLogicFrame(25000);
        for(int i=0;i<${cases.length*observations+1};i++)System.out.printf("%08x ",g.rw(0x02000940+i*4));
        Files.write(Paths.get(args[0]),g.save());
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
    const p=path.join(tmp,"FlashBankSelector.java");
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
        const persisted=path.join(d,"actual.sav");
        const actual=decode(run(java,["-XX:-UsePerfData","-Xmx120m","-cp",classes,
            "com.gba2apk.game.FlashBankSelector",persisted]));
        for(const [i,expected] of f.result.entries())
            assert.deepEqual(actual[i],expected,`${label} selector #${i}: ${JSON.stringify(cases[i])}`);
        assert.deepEqual(fs.readFileSync(persisted),expectedSave,label+" exact dual-bank save");
    }
    console.log(`PASS ${cases.length*4} Flash128 selector sequences, ${cases.length*observations*4} observations, valid selector, malformed payload, one-shot latch and neighbor isolation.`);
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
