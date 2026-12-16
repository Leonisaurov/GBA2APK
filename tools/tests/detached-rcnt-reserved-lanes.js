"use strict";
// Real detached ARM/Thumb guests exercise subword writes to the RCNT mode selector.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."), java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
if(process.argv.length>3)throw Error("usage: node detached-rcnt-reserved-lanes.js [trusted-mGBA-libretro.so]");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-rcnt-"));
const base=0x08000000,sink=0x02000940,mark=0x345ecb91;
// Bits 9–13 are always zero in the RCNT selector; bits 0–3 are
// externally driven pins, excluded from the comparison. All four
// high-mode pairs are exercised without any active serial driver.
const modeWitness=process.env.RCNT_MODE_PIN_WITNESS==="1";
const pinWitness=modeWitness||process.env.RCNT_SERIAL_PIN_WITNESS==="1";
const baseline=process.env.RCNT_EXPECT_ECHO_GAP==="1";
if(pinWitness&&!oracle)throw Error("serial pin witness requires pinned stock mGBA");
if(baseline&&(!pinWitness||modeWitness))throw Error("echo-gap baseline requires the serial-only pin witness");
// Compare mode transitions and steady driverless states against
// GBASIOWriteRCNT in pinned mGBA. Keep the older serial-only fixture
// separate so its previous echo-gap reproduction stays meaningful.
const cases=modeWitness?[
    [1,0,0x813f], // reset-selected GPIO; do not echo pins
    [0,0,0x45],[0,1,0xc1], // GPIO to JoyBus, preserving pin readback
    [1,0,0xc07b],[2,0,0x1234c186], // JoyBus halfword/word writes
    [1,0,0x41ad],[0,0,0xf8], // back to serial, then same mode
    [2,0,0x4321801d],[0,1,0x01], // serial→GPIO→serial
    [1,0,0xc1b3],[0,0,0x7e],[2,0,0x98760117], // serial→JoyBus→serial
]:pinWitness?[
    [1,0,0],[0,0,0xaf],[0,0,0x45],[0,1,0x41],
    [1,0,0x013a],[1,0,0x40e4],[2,0,0xab75409c],
    [2,0,0x2460011a],[0,0,0xc0],[0,0,0x3f],
]:[
    [2,0,0xbe27fff0],[1,0,0x6da0],[0,0,0xf5],[0,1,0x3f],
    [0,1,0x7f],[0,1,0xbf],[0,1,0xff],[0,0,0x10],
    [1,0,0xa750],[2,0,0x81f97f80],[0,1,0x1e],[0,0,0x00],
    [2,0,0x1975dec0],[1,0,0x01c0],[2,0,0x12340000],
];
const reads=[[0,0],[0,1],[1,0],[2,0],[1,-2]];
function run(cmd,args){
    const p=spawnSync(cmd,args,{cwd:root,encoding:"utf8",timeout:65000});
    if(p.error)throw p.error;
    assert.equal(p.status,0,p.stdout+p.stderr);return p.stdout.trim();
}
function fixture(thumb,layout){
    const rom=Buffer.alloc(0x4000), boot=layout?0x1c0:0xc0,
        entry=layout?(thumb?0x512:0x510):0x400, step=0xc0;
    const regs=layout?[6,3,4]:[0,1,2], [io,val,out]=regs;
    const w=(at,v)=>rom.writeUInt32LE(v>>>0,at);
    let pc=entry,pool=entry+0x90;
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
    let rcnt=0,writeEcho=0;const key=layout?0x031a:0x0235;
    for(const [i,[width,lane,value]] of cases.entries()){
        const begin=entry+i*step;
        pc=begin;pool=(begin+0x90+3)&~3;
        lit(io,0x04000130);lit(out,sink+i*reads.length*4);
        if(i===0){lit(val,key);mem(false,1,val,io,2);}
        lit(val,value);mem(false,width,val,io,lane+4);
        if(width!==0)rcnt=value&0xc1f0;
        else if(lane===0)rcnt=(rcnt&0xff00)|(value&0xf0);
        else rcnt=((rcnt&0xff)|(value<<8))&0xc1f0;
        if(width!==0||lane===0)writeEcho=value&15;
        for(const [j,[size,offset]] of reads.entries()){
            mem(true,size,val,io,offset+4);mem(false,2,val,out,j*4);
        }
        result.push([rcnt&255,rcnt>>>8,rcnt,rcnt,key]);
        result.at(-1).echo=writeEcho;
        branch(begin+step);
        assert.ok(pc<begin+0x90&&pool<=begin+step);
    }
    pc=entry+cases.length*step;pool=(pc+0x30+3)&~3;
    lit(out,sink+cases.length*reads.length*4);lit(val,mark);mem(false,2,val,out,0);
    op(thumb?0x2000|(val<<8):0xe3a00000|(val<<12));
    op(thumb?0xdf03:0xef030000);branch(pc);
    return {rom,result};
}
const probe=`package com.gba2apk.game;
final class RcntReservedLanes {
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge still present");
        Game g=new Game(new byte[0]);
        g.stepLogicFrame(20000);
        for(int i=0;i<${cases.length*reads.length+1};i++)System.out.printf("%08x ",g.rw(0x02000940+i*4));
        // Older snapshots can contain these physically backed bytes.
        g.io[0x134]=(byte)0x57;
        g.io[0x135]=(byte)0xff;
        if(g.rb(0x04000135)!=0xc1 || g.rh(0x04000134)!=0xc157
                || (g.rw(0x04000134)&65535)!=0xc157)
            throw new AssertionError("stale reserved serial bits visible");
        ${pinWitness&&!baseline?`
        // Preserve a known latched input state; do not force the nibble
        // to zero, and do not widen this proven update into GPIO.
        g.io[0x134]=0x57; g.io[0x135]=0;
        g.wh(0x04000134,0x413a);
        if(g.rh(0x04000134)!=0x4137)throw new AssertionError("guest replaced existing serial pins");
        g.wh(0x04000134,0x805a);
        if(g.rh(0x04000134)!=0x8057)throw new AssertionError("GPIO transition replaced input pins");
        g.wh(0x04000134,0xc17c);
        if(g.rh(0x04000134)!=0xc177)throw new AssertionError("JoyBus transition replaced input pins");
        g.wh(0x04000134,0x019e);
        if(g.rh(0x04000134)!=0x0197)throw new AssertionError("serial transition replaced input pins");
        `:""}
    }
}`;
const python=String.raw`
from pathlib import Path
import ctypes,runpy,struct,sys
if sys.argv[5]=="pinned":
    library=ctypes.CDLL(sys.argv[2])
    assert ctypes.c_char_p.in_dll(library,"gitCommit").value==b"26b7884bc25a5933960f3cdcd98bac1ae14d42e2"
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
    assert.equal(words.length,cases.length*reads.length);
    // Ignore live pin states and the unrelated upper half of the word.
    const masks=pinWitness?[0xff,0xff,0xffff,0xffff,0xffff]:[0xf0,0xff,0xfff0,0xfff0,0xffff];
    return cases.map((_,i)=>words.slice(i*reads.length,(i+1)*reads.length).map((n,j)=>n&masks[j]));
}
try {
    const p=path.join(tmp,"RcntReservedLanes.java");
    fs.writeFileSync(p,probe);
    for(const layout of [0,1])for(const thumb of [false,true]){
        const d=fs.mkdtempSync(path.join(tmp,"guest-")),cart=path.join(d,"guest.gba"),
            gen=path.join(d,"generated"), classes=path.join(d,"classes"),f=fixture(thumb,layout);
        const label=`${thumb?"Thumb":"ARM"} layout=${layout}`;
        fs.mkdirSync(classes);fs.writeFileSync(cart,f.rom);
        if(oracle){
            const reference=run("python3",["-c",python,"tools/tests/dma-writeonly-openbus-oracle.py",
                oracle,cart,String(cases.length*reads.length),pinWitness?"pinned":"general"]);
            assert.deepEqual(decode(reference),f.result.map(row=>row.slice()),"mGBA "+label);
            console.log("mGBA matches: "+label);
        }
        run(process.execPath,["tools/recompiler.js",cart,"320","--profile","tools/profile-empty.json",
            "--java-dir",gen,"--no-cartridge","--audit",path.join(d,"report.json")]);
        fs.unlinkSync(cart);
        run(java,["-XX:-UsePerfData","-Xmx320m","-XX:ActiveProcessorCount=1",
            "-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8","-d",classes,
            ...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),p]);
        const actual=decode(run(java,["-XX:-UsePerfData","-Xmx120m","-cp",classes,
            "com.gba2apk.game.RcntReservedLanes"]));
        for(const [i,row] of f.result.entries()){
            const expected=row.slice();
            if(baseline)for(const k of [0,2,3])expected[k]|=row.echo;
            assert.deepEqual(actual[i],expected,`${label} write #${i}: ${cases[i]}`);
        }
    }
    console.log(modeWitness?"PASS 48 driverless RCNT selector and pin cases, 240 ARM/Thumb readbacks match stock":pinWitness?(baseline?
        "PASS baseline captures 40 serial RCNT cases: Java echoes guest pin writes; stock pins stay unchanged":
        "PASS 40 serial RCNT pin cases, 200 ARM/Thumb readbacks match stock; adjacent KEYCNT intact"):
        "PASS 60 RCNT mode selector cases, 300 observations, reserved bits and adjacent KEYCNT.");
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
