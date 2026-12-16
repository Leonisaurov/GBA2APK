"use strict";
// Real detached ARM/Thumb guests exercise DAC cutoff and retrigger isolation of the three envelope-owned PSG channels.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
// The witness concerns channel status only, not envelope timing or mixed PCM.
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."), java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
if(!oracle||process.argv.length!==3)
    throw Error("usage: node detached-psg-dac-trigger.js trusted-mGBA-libretro.so");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-psg-dac-trigger-"));
const base=0x08000000,sink=0x02000940,mark=0x345ecb91;
const observations=19;
function run(cmd,args){
    const p=spawnSync(cmd,args,{cwd:root,encoding:"utf8",timeout:65000});
    if(p.error)throw p.error;
    assert.equal(p.status,0,p.stdout+p.stderr);return p.stdout.trim();
}
function fixture(thumb,layout,control){
    const rom=Buffer.alloc(0x8000), boot=layout?0x1c0:0xc0,
        entry=layout?(thumb?0x512:0x510):0x400;
    const [io,val,out]=layout?[7,6,5]:[5,6,4];
    const w=(at,v)=>rom.writeUInt32LE(v>>>0,at);
    let pc=entry,pool=(entry+0x363)&~3;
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
    function store(offset,width,v){
        lit(io,0x04000000+offset);lit(val,v);mem(false,width,val,io,0);
    }
    function capture(index,offset){
        lit(io,0x04000000+offset);mem(true,1,val,io,0);
        mem(false,2,val,out,index*4);
    }
    lit(out,sink);
    store(0x84,1,0x80);store(0x82,1,2);
    // Two squares + noise, independent envelope registers and status bits.
    const channels=[[0x62,0x64,1],[0x68,0x6c,2],[0x78,0x7c,8]];
    for(const [env,trigger] of channels){store(env,1,0x9100);store(trigger+1,0,0x80);}
    let ix=0;
    const expected=[];
    function status(active){capture(ix++,0x84);expected.push(0x80|active);}
    status(11);
    for(const [n,[env,trigger,bit]] of channels.entries()){
        const peers=11^bit;
        const width=(n+Number(thumb)+layout)%2;
        function envelope(byte){
            store(env+(width===0?1:0),width,width===0?byte:byte<<8);
        }
        envelope(0x07); // period alone does not power the DAC.
        status(peers);
        store(trigger+1,0,0x80); // An explicit trigger cannot start a powered-off DAC.
        status(peers);
        envelope(0x08); // Direction bit alone powers the DAC, does not start it.
        if(control)store(trigger+1,0,0x80); // Distinguishable early-start mutant.
        status(control?11:peers);
        store(trigger+1,0,0x80);
        status(11);
        envelope(0x80); // Initial volume alone powers the DAC.
        status(11);
        envelope(0x01);
        status(peers);
        envelope(0x80);
        store(trigger+1,0,0x80);
    }
    lit(val,mark);mem(false,2,val,out,observations*4);
    assert.ok(pc<entry+0x360&&pool<=rom.length);
    op(thumb?0x2000|(val<<8):0xe3a00000|(val<<12));
    op(thumb?0xdf03:0xef030000);branch(pc);
    return {rom,expected};
}
const probe=`package com.gba2apk.game;
final class PsgDacTrigger {
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        Game g=new Game(new byte[0]);
        for(int i=0;i<8&&g.rw(0x02000940+${observations*4})!=${mark};i++)
            g.stepLogicFrame(200000);
        for(int i=0;i<${observations+1};i++)System.out.printf("%08x ",g.rw(0x02000940+i*4));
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
    assert.equal(words.length,observations);
    return words;
}
try {

    const p=path.join(tmp,"PsgDacTrigger.java");
    fs.writeFileSync(p,probe);
    const baseline=new Map();
    for(const layout of [0,1])for(const thumb of [false,true])for(const control of [false,true]){
        const d=fs.mkdtempSync(path.join(tmp,"guest-")),cart=path.join(d,"guest.gba"),
            gen=path.join(d,"generated"), classes=path.join(d,"classes"),f=fixture(thumb,layout,control);
        const label=`${thumb?"Thumb":"ARM"} layout=${layout} control=${control}`;
        fs.mkdirSync(classes);fs.writeFileSync(cart,f.rom);
        {
            const reference=run("python3",["-c",python,"tools/tests/dma-writeonly-openbus-oracle.py",
                oracle,cart,String(observations)]);
            assert.deepEqual(decode(reference),f.expected,"mGBA "+label);
            console.log("mGBA matches: "+label);
        }
        run(process.execPath,["tools/recompiler.js",cart,"320","--profile","tools/profile-empty.json",
            "--java-dir",gen,"--no-cartridge","--audit",path.join(d,"report.json")]);
        fs.unlinkSync(cart);
        run(java,["-XX:-UsePerfData","-Xmx320m","-XX:ActiveProcessorCount=1",
            "-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8","-d",classes,
            ...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),p]);
        const actual=decode(run(java,["-XX:-UsePerfData","-Xmx120m","-cp",classes,
            "com.gba2apk.game.PsgDacTrigger"]));
        assert.deepEqual(actual,f.expected,label);
        const key=`${layout}/${thumb}`;
        if(!control)baseline.set(key,actual);
        else {
            const before=baseline.get(key);
            const changes=actual.flatMap((v,i)=>v===before[i]?[]:[[i,v^before[i]]]);
            // The mutant restarts only the requested channel one read too
            // early. It cannot be accepted as the regular sequence.
            assert.deepEqual(changes,[[3,1],[9,2],[15,8]],label+" early-trigger contrast");
        }
    }
    console.log("PASS PSG DAC cutoff and explicit retrigger: 76 regular and 76 early-start-control status reads, isolated peer bits.");
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
