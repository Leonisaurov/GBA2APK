"use strict";
// ARM/Thumb guests write the PSG controls without triggering voices and
// read back byte/halfword lanes. The optional executable runs the exact
// same authored guest in an independent stock mGBA core.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."), java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
if(process.argv.length>3)throw Error("usage: node detached-psg-control-readback.js [trusted-mGBA-oracle-executable]");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-psg-control-"));
const base=0x08000000,sink=0x02000400,mark=0x718ca394;
const masks=[[0x62,0xffc0],[0x64,0x4000],[0x68,0xffc0],[0x6c,0x4000],
    [0x72,0xe000],[0x74,0x4000],[0x78,0xff00],[0x7c,0x40ff]];
// Bit 15 is only set on parameter writes (never trigger a channel).
const cases=masks.flatMap(([reg,mask])=>
    (mask===0x4000||reg===0x7c?[0,0x012a,0x487f,0x7fff,0x4000,0x0801]:
        [0,0x03ff,0xa52a,0xffff,0x4000,0x0801]).map(v=>[reg,mask,v]));
const reads=[[0,0],[0,1],[1,0]];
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
    w(boot,0xe321f0df); // Interrupts disabled; no tone channel or timer is started.
    if(thumb){w(boot+4,0xe59f0000);w(boot+8,0xe12fff10);w(boot+12,base+entry+1);}
    else w(boot+4,0xea000000|((entry-boot-12)>>2));
    const result=[];
    for(const [i,[reg,mask,value]] of cases.entries()){
        const begin=entry+i*step;
        pc=begin;pool=(begin+0x90+3)&~3;
        if(i===0){lit(io,0x04000084);lit(val,0x80);mem(false,1,val,io,0);}
        lit(io,0x04000000+reg);lit(out,sink+i*reads.length*4);
        lit(val,value);mem(false,1,val,io,0);
        for(const [j,[size,offset]] of reads.entries()){
            mem(true,size,val,io,offset);mem(false,2,val,out,j*4);
        }
        const latched=value&mask;
        result.push([latched&255,latched>>>8,latched]);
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
final class PsgControlReadback {
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge still present");
        Game g=new Game(new byte[0]);
        g.stepLogicFrame(20000);
        for(int i=0;i<${cases.length*reads.length+1};i++)System.out.printf("%08x ",g.rw(0x02000400+i*4));
        // Guest reads are masked but the backing latches still hold the
        // oscillator frequency, duty/length inputs, and noise polynomial.
        for(int a:new int[]{0x64,0x6c,0x74}){
            if((g.io[a]&255)!=1||(g.io[a+1]&255)!=0)
                throw new AssertionError("lost backing frequency");
        }
    }
}`;
const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
function decode(s){
    assert.match(s,/^(?:[0-9a-f]{8} )*[0-9a-f]{8}$/);
    const words=s.split(" ").map(v=>parseInt(v,16));
    assert.equal(words.pop(),mark,"guest completion");
    assert.equal(words.length,cases.length*reads.length);
    return cases.map((_,i)=>words.slice(i*reads.length,(i+1)*reads.length));
}
try {
    const p=path.join(tmp,"PsgControlReadback.java");
    fs.writeFileSync(p,probe);
    for(const layout of [0,1])for(const thumb of [false,true]){
        const d=fs.mkdtempSync(path.join(tmp,"guest-")),cart=path.join(d,"guest.gba"),
            gen=path.join(d,"generated"), classes=path.join(d,"classes"),f=fixture(thumb,layout);
        const label=`${thumb?"Thumb":"ARM"} layout=${layout}`;
        fs.mkdirSync(classes);fs.writeFileSync(cart,f.rom);
        if(oracle){
            const reference=run(oracle,[cart,String(cases.length*reads.length)]);
            assert.deepEqual(decode(reference),f.result,"mGBA "+label);
            console.log("mGBA matches: "+label);
        }
        run(process.execPath,["tools/recompiler.js",cart,"320","--profile","tools/profile-empty.json",
            "--java-dir",gen,"--no-cartridge","--audit",path.join(d,"audit.json")]);
        fs.unlinkSync(cart);
        run(java,["-XX:-UsePerfData","-Xmx320m","-XX:ActiveProcessorCount=1",
            "-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8","-d",classes,
            ...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),p]);
        const actual=decode(run(java,["-XX:-UsePerfData","-Xmx120m","-cp",classes,
            "com.gba2apk.game.PsgControlReadback"]));
        for(const [i,expected] of f.result.entries())
            assert.deepEqual(actual[i],expected,`${label} write #${i}: ${cases[i]}`);
    }
    console.log("PASS 192 PSG control guest cases, 576 observations; latched oscillator inputs preserved.");
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
