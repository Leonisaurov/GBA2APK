"use strict";
// Exercise width-specific IE/IF acknowledgment behavior in detached ARM/Thumb guests.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."), java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
if(!oracle||process.argv.length>3)throw Error("usage: node detached-irq-ack.js trusted-mGBA-libretro.so");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-irq-ack-"));
const base=0x08000000,sink=0x02000940,mark=0x3587c1ab;
// Generate pending flags using real DMA channels (high IF byte) and a
// short autonomous timer pulse (low IF byte), with CPU IRQs masked.
const cases=[],observations=8;
const ieLegal=(off,size,value)=>off===0x201?value&63:off===0x200&&size===1?value&0x3fff:off===0x200&&size===2?value&0xffff3fff:value;
for(const [off,size] of [[0x200,0],[0x201,0],[0x202,0],[0x203,0],[0x200,1],[0x202,1],[0x200,2]])
    for(const value of [0,0x55,0x89,0xffff,0x8908,0x89082961,0xf700fd02])cases.push({off,size,value:ieLegal(off,size,value)});
function run(cmd,args){
    const p=spawnSync(cmd,args,{cwd:root,encoding:"utf8",timeout:65000});
    if(p.error)throw p.error;
    assert.equal(p.status,0,p.stdout+p.stderr);return p.stdout.trim();
}
function fixture(thumb,layout){
    const rom=Buffer.alloc(0x20000), boot=layout?0x1c0:0xc0,
        entry=layout?(thumb?0x512:0x510):0x400, step=0x300;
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
    const reference=[],stock=[];
    for(const [i,{off,size,value}] of cases.entries()){
        const begin=entry+i*step;
        pc=begin;pool=(begin+0x1b0+3)&~3;
        lit(out,sink+i*observations*4);
        function storeReg(address,size,value){
            lit(io,0x04000000+address);lit(val,value);mem(false,size,val,io,0);
        }
        function capture(j,address,size){
            lit(io,0x04000000+address);mem(true,size,val,io,0);mem(false,2,val,out,j*4);
        }
        storeReg(0x202,1,0xffff);
        storeReg(0x200,1,0x2ace);
        for(const channel of [0,3]){
            const dma=0xb0+12*channel;
            storeReg(dma,2,sink);storeReg(dma+4,2,0x02000020+4*channel);
            storeReg(dma+8,2,0xc0000001);
        }
        storeReg(0x100,2,0x00c0ffff); // /1, IRQ enabled and enabled.
        // Cross a translated block boundary before sampling the timer output.
        branch(pc+(thumb?4:8));op(thumb?0x46c0:0xe1a00000);
        capture(0,0x200,2);
        storeReg(0x102,1,0);
        capture(1,0x202,1);
        storeReg(off,size,value);
        capture(2,0x200,2);capture(3,0x200,0);capture(4,0x201,0);
        capture(5,0x202,1);capture(6,0x202,0);capture(7,0x203,0);
        let ie=0x2ace, flags=0x0908;
        let acknowledge=0;
        if(size===2){ie=value&0x3fff;acknowledge=value>>>16;}
        else if(off===0x200)ie=size===1?value&0x3fff:(ie&0x3f00)|(value&255);
        else if(off===0x201)ie=(ie&255)|((value&63)<<8);
        else if(off===0x202)acknowledge=value&(size===1?65535:255);
        else if(off===0x203)acknowledge=(value&255)<<8;
        flags&=~acknowledge;
        reference.push([0x09082ace,0x0908,ie|(flags<<16),ie&255,ie>>8,flags,flags&255,flags>>8]);
        // Pinned stock merges the other pending byte into its write mask.
        const bad=off===0x202&&size===0?(flags&255):off===0x203?flags&0xff00:flags;
        stock.push([0x09082ace,0x0908,ie|(bad<<16),ie&255,ie>>8,bad,bad&255,bad>>8]);
        branch(begin+step);
        assert.ok(pc<begin+0x1b0&&pool<=begin+step);
    }
    pc=entry+cases.length*step;pool=(pc+0x30+3)&~3;
    lit(out,sink+cases.length*observations*4);lit(val,mark);mem(false,2,val,out,0);
    op(thumb?0x2000|(val<<8):0xe3a00000|(val<<12));
    op(thumb?0xdf03:0xef030000);branch(pc);
    return {rom,reference,stock};
}
const probe=`package com.gba2apk.game;
final class IrqAck {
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
marker=struct.pack("<I",0x3587c1ab)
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
    let byteLaneDifferences=0;
    const p=path.join(tmp,"IrqAck.java");
    fs.writeFileSync(p,probe);
    for(const layout of [0,1])for(const thumb of [false,true]){
        const d=fs.mkdtempSync(path.join(tmp,"guest-")),cart=path.join(d,"guest.gba"),
            gen=path.join(d,"generated"), classes=path.join(d,"classes"),f=fixture(thumb,layout);
        const label=`${thumb?"Thumb":"ARM"} layout=${layout}`;
        fs.mkdirSync(classes);fs.writeFileSync(cart,f.rom);
        {
            const reference=run("python3",["-c",python,"tools/tests/dma-writeonly-openbus-oracle.py",
                oracle,cart,String(cases.length*observations)]);
            for(const [i,row] of decode(reference).entries()){
                assert.deepEqual(row,f.stock[i], "mGBA "+label+" case "+i+" "+JSON.stringify(cases[i]));
                if(row.some((v,j)=>v!==f.reference[i][j]))byteLaneDifferences++;
            }
            console.log("Pinned mGBA matches stock model: "+label);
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
            "com.gba2apk.game.IrqAck"]));
        for(const [i,expected] of f.reference.entries()){
            assert.deepEqual(actual[i],expected,`${label} IRQ case #${i}: ${JSON.stringify(cases[i])}`);
        }
    }
    assert.equal(byteLaneDifferences,cases.filter(c=>c.size===0 && c.off>=0x202).length*4);
    console.log(`PASS ${cases.length*4} IRQ IE/IF write sequences, ${cases.length*observations*4} observations; ${byteLaneDifferences} pinned stock cross-byte differences.`);
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
