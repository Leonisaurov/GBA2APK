"use strict";
// Real detached ARM/Thumb guests exercise DMA low source inhibition at the EWRAM boundary.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."), java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
if(!oracle||process.argv.length!==3)throw Error("usage: node detached-dma-low-sad.js trusted-mGBA-libretro.so");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-dma-low-sad-"));
const base=0x08000000,sink=0x02000940,mark=0x345ecb91;
// Prime each channel, then attempt two beats from just below EWRAM.
const cases=[];
for(const channel of [0,1,2,3])for(const width of [1,2])for(const form of ["word","split","valid"])
    cases.push({channel,width,form});
const observations=5,baseline=process.env.DMA_LOW_SAD_BASELINE==="1";
let crosses=0;
function run(cmd,args){
    const p=spawnSync(cmd,args,{cwd:root,encoding:"utf8",timeout:65000});
    if(p.error)throw p.error;
    assert.equal(p.status,0,p.stdout+p.stderr);return p.stdout.trim();
}
function fixture(thumb,layout){
    const rom=Buffer.alloc(0x8000), boot=layout?0x1c0:0xc0,
        entry=layout?(thumb?0x512:0x510):0x400, step=0x240;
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
    rom.write("DMA LOW SAD ",0xa0);rom.write("TSTA",0xac);

    for(const [i,{channel,width,form}] of cases.entries()){
        const begin=entry+i*step;
        pc=begin;pool=(begin+0x150+3)&~3;
        lit(out,sink+i*observations*4);
        function store(address,size,value){lit(io,address);lit(val,value);mem(false,size,val,io,0);}
        function capture(j,address,size){
            lit(io,address);mem(true,size,val,io,0);mem(false,2,val,out,j*4);
        }
        const low=0x0600+i*16,sad=0x02004100+i*16,sink0=0x03000000+low,
            sink1=0x03002000+low,alias=0x02000000,mmio=0x040000b0+12*channel;
        const signature=(0xd6b8c41f^layout^(i<<16))>>>0;
        store(sad,2,signature);store(sad+4,2,0x1a6523b7);
        store(sink1,2,0x93850723);store(sink1+4,2,0x285197e4);
        store(alias,2,0xa51c6b81);store(alias+4,2,0x65c42317);
        store(mmio,2,sad);store(mmio+4,2,sink0);
        const ctl=0xc000|(width===2?0x400:0);
        store(mmio+8,2,(ctl<<16)|1);
        const invalid=0x02000000-(1<<width);
        if(form==="word")store(mmio,2,invalid);
        if(form==="split"){store(mmio,1,invalid&0xffff);store(mmio+2,1,invalid>>>16);}
        if(form==="valid")store(mmio,2,sad);
        store(mmio+4,2,sink1);
        store(0x04000202,1,0x3fff);
        store(mmio+8,2,(ctl<<16)|2);
        capture(0,sink0,2);capture(1,sink1,2);capture(2,sink1+4,2);
        capture(3,mmio+10,1);capture(4,0x04000202,1);
        const valid=form==="valid";
        result.push([width===2?signature:signature&0xffff,width===2?signature:
            ((signature&0xffff)|((valid?signature>>>16:signature&0xffff)<<16))>>>0,
            width===2?(valid?0x1a6523b7:signature):0x285197e4,ctl&0x7fff,1<<(8+channel)]);
        branch(begin+step);
        assert.ok(pc<begin+0x150&&pool<=begin+step);
    }
    pc=entry+cases.length*step;pool=(pc+0x30+3)&~3;
    lit(out,sink+cases.length*observations*4);lit(val,mark);mem(false,2,val,out,0);
    op(thumb?0x2000|(val<<8):0xe3a00000|(val<<12));
    op(thumb?0xdf03:0xef030000);branch(pc);
    return {rom,result};
}
const probe=`package com.gba2apk.game;
final class DmaLowSad {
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
    const p=path.join(tmp,"DmaLowSad.java");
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
        const actual=decode(run(java,["-XX:-UsePerfData","-Xmx120m","-cp",classes,
            "com.gba2apk.game.DmaLowSad"]));
        for(const [i,expected] of f.result.entries()){
            const c=cases[i],want=expected.slice();
            if(baseline&&c.form!=="valid"){
                if(c.width===2)want[2]=0xa51c6b81;
                else want[1]=((want[1]&65535)|0x6b810000)>>>0;
                crosses++;
            }
            assert.deepEqual(actual[i],want,`${label} read #${i}: ${JSON.stringify(c)}`);
        }
    }
    if(baseline){assert.equal(crosses,64);console.log("BASELINE 64 invalid SADs reached EWRAM on the second beat");}
    else console.log(`PASS ${cases.length*4} low SAD sequences, ${cases.length*observations*4} observations; invalid sources stay inhibited and use the primed latch; valid source still advances.`);
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
