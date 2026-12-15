"use strict";
// Real detached ARM/Thumb guests exercise immediate/settled Flash sector erase status.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."), java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
if(!oracle||process.argv.length!==3)
    throw Error("usage: node detached-flash-sector-poll-gap.js trusted-mGBA-libretro.so");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-flash-sector-poll-"));
const base=0x08000000,sink=0x02000940,mark=0x345ecb91;
// Characterize the pinned stock core, not the electrical behavior of a chip.
const cases=[0x3000,0x4001,0x5ffe,0x6fff];
const observations=10;
function run(cmd,args){
    const p=spawnSync(cmd,args,{cwd:root,encoding:"utf8",timeout:65000});
    if(p.error)throw p.error;
    assert.equal(p.status,0,p.stdout+p.stderr);return p.stdout.trim();
}
function fixture(thumb,layout,bank){
    const rom=Buffer.alloc(0x8000), boot=layout?0x1c0:0xc0,
        entry=layout?(thumb?0x512:0x510):0x400, step=0x600;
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
    rom.write(bank<0?"FLASH512_V130":"FLASH1M_V103",0x7000,"ascii");
    const stock=[],detached=[];
    for(const [i,offset] of cases.entries()){
        const begin=entry+i*step;
        pc=begin;pool=(begin+0x320+3)&~3;
        lit(out,sink+i*observations*4);
        const flash=0x0e000000,at=flash+offset,other=flash+0x2057;
        const store=(a,b)=>{lit(io,a);lit(val,b);mem(false,0,val,io,0);};
        function read(a,index){
            lit(io,a);mem(true,0,val,io,0);mem(false,2,val,out,index*4);
        }
        function pause(count){
            lit(7,count);
            op(thumb?0x3f01:0xe2577001); // SUBS r7,r7,#1
            op(thumb?0xd1fd:0x1afffffd); // BNE to SUBS
        }
        const unlock=()=>{store(flash+0x5555,0xaa);store(flash+0x2aaa,0x55);};
        const cmd=cmd=>{unlock();store(flash+0x5555,cmd);};
        const put=(a,b)=>{cmd(0xa0);store(a,b);pause(384);};
        const peer=flash+(offset&0xf000)+((offset+0x451)&0xfff);
        const select=which=>{if(bank>=0){cmd(0xb0);store(flash,which);}};
        if(bank>=0){select(bank^1);put(at,0x42);select(bank);}
        put(other,0x5a);put(peer,0x6c);put(at,0x23);
        read(at,0);read(peer,1);
        cmd(0x80);unlock();store(at,0x30);
        read(at,2);read(peer,3);read(other,4);
        // A bank switch during the stock settling event is intentionally
        // observable: the mask follows the offset, not the physical bank.
        // Flash512's two extra observations are neighbor controls instead.
        select(bank^1);read(bank<0?other:at,5);
        pause(5700);
        read(bank<0?other:at,6);
        select(bank);read(at,7);read(peer,8);read(other,9);
        // Pinned mGBA's low DQ7 busy status (0x5f) covers the entire
        // latched sector. This is not a silicon timing or DQ6 claim.
        stock.push([0x23,0x6c,0x5f,0x5f,0x5a,bank<0?0x5a:0x5f,bank<0?0x5a:0x42,0xff,0xff,0x5a]);
        detached.push([0x23,0x6c,0xff,0xff,0x5a,bank<0?0x5a:0x42,bank<0?0x5a:0x42,0xff,0xff,0x5a]);
        branch(begin+step);
        assert.ok(pc<begin+0x320&&pool<=begin+step);
    }
    pc=entry+cases.length*step;pool=(pc+0x30+3)&~3;
    lit(out,sink+cases.length*observations*4);lit(val,mark);mem(false,2,val,out,0);
    op(thumb?0x2000|(val<<8):0xe3a00000|(val<<12));
    op(thumb?0xdf03:0xef030000);branch(pc);
    return {rom,stock,detached};
}
const probe=`package com.gba2apk.game;
final class FlashSectorPollGap {
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE||Program.SAVE_KIND!=Integer.parseInt(args[0]))throw new AssertionError("wrong detached Flash kind");
        Game g=new Game(new byte[0]);
        for(int i=0;i<12&&g.rw(0x02000940+${cases.length*observations*4})!=${mark};i++)
            g.stepLogicFrame(200000);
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
assert pos>=count*4 and state.find(marker,pos+1)==-1, (pos, state[:160].hex())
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
    const p=path.join(tmp,"FlashSectorPollGap.java");
    fs.writeFileSync(p,probe);
    for(const bank of [-1,0,1])for(const layout of [0,1])for(const thumb of [false,true]){
        const d=fs.mkdtempSync(path.join(tmp,"guest-")),cart=path.join(d,"guest.gba"),
            gen=path.join(d,"generated"), classes=path.join(d,"classes"),f=fixture(thumb,layout,bank);
        const label=`${thumb?"Thumb":"ARM"} layout=${layout} ${bank<0?"Flash512":"Flash1M bank="+bank}`;
        fs.mkdirSync(classes);fs.writeFileSync(cart,f.rom);
        {
            const reference=run("python3",["-c",python,"tools/tests/dma-writeonly-openbus-oracle.py",
                oracle,cart,String(cases.length*observations)]);
            assert.deepEqual(decode(reference),f.stock,"mGBA "+label);
            console.log("mGBA matches: "+label);
        }
        run(process.execPath,["tools/recompiler.js",cart,"320","--profile","tools/profile-empty.json",
            "--java-dir",gen,"--no-cartridge","--audit",path.join(d,"report.json")]);
        const report=JSON.parse(fs.readFileSync(path.join(d,"report.json"),"utf8"));
        for(const name of ["missingStaticEdges","unresolvedIndirect","externalDirectEdges","unloweredSites"])
            assert.equal(report.findings[name],0,name);
        fs.unlinkSync(cart);
        run(java,["-XX:-UsePerfData","-Xmx320m","-XX:ActiveProcessorCount=1",
            "-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8","-d",classes,
            ...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),p]);
        const actual=decode(run(java,["-XX:-UsePerfData","-Xmx120m","-cp",classes,
            "com.gba2apk.game.FlashSectorPollGap",bank<0?"1":"2"]));
        for(const [i,expected] of f.detached.entries()){
            assert.deepEqual(actual[i],expected,`${label} write #${i}: ${JSON.stringify(cases[i])}`);
            for(const [j,value] of actual[i].entries())if(f.stock[i][j]!==value)contrasts++;
        }
    }
    assert.equal(contrasts,128);
    console.log(`PASS ${cases.length*12} Flash512/Flash1M sequences, ${cases.length*observations*12} observations; ${contrasts} early busy contrasts, settled target and neighbor sector controls agree.`);
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
