"use strict";
// Independent original guests: retarget the comparator during a live scanline,
// not merely at a scanline crossing. Timing of IRQ dispatch is not asserted.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
const ref=process.argv[2]&&path.resolve(process.argv[2]);
if(process.argv.length>3)throw new Error("usage: node detached-vcount-write-edge.js [trusted-mGBA-libretro.so]");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-vcount-write-")),MARK=0x7c8439da,SINK=0x02000400;
const compare=0x04000004, irq=0x04000202, WIDTH=6;
function run(cmd,args){
    const r=spawnSync(cmd,args,{cwd:root,timeout:65000,encoding:"utf8"});
    if(r.error)throw r.error;
    assert.equal(r.status,0,r.stdout+r.stderr);return r.stdout.trim();
}
// Each row gives the expected match and IF *after* one operation. These are
// hand-enumerated, not obtained by reusing the implementation's edge predicate.
const cases=[
    ["enabled → high", (n)=>[
        [0,0x20,n+1,0x20,0],[1,n,n,0x24,4],[-1,4,n,0x24,0],[1,n,n,0x24,0],
    ]],
    ["high → late enable", (n)=>[
        [1,n,n,0x04,0],[0,0x20,n,0x24,0],
    ]],
    ["word enter → exit → re-enter", (n)=>[
        [4,0xba320020|(n<<8),n,0x24,4],[-1,4,n,0x24,0],
        [4,0xffff0020|((n+1)<<8),n+1,0x20,0],[4,0x31770020|(n<<8),n,0x24,4],
    ]],
    ["halfword at match", (n)=>[
        [2,(n<<8)|0x20,n,0x24,4],[-1,4,n,0x24,0],
        [2,(n<<8)|0x30,n,0x34,0],[0,0x00,n,0x04,0],[0,0x20,n,0x24,0],
    ]],
    ["disabled then halfword retarget", (n)=>[
        [2,n<<8,n,0x04,0],[2,((n+1)<<8)|0x20,n+1,0x20,0],
        [2,(n<<8)|0x20,n,0x24,4],[-1,4,n,0x24,0],
    ]],
];
const frames=cases.reduce((total,[,make],i)=>total+make(36+7*i).length,0);
function fixture(thumb,variant){
    const rom=Buffer.alloc(0x4000),boot=variant?0x1c0:0xc0,
        entry=variant?(thumb?0x652:0x650):0x500, stride=0x380,
        [address,val,out]=variant?[5,6,3]:[0,1,2];
    const w=(a,v)=>rom.writeUInt32LE(v>>>0,a);
    let pc=entry,pool=(entry+0x280+3)&~3;
    function op(v){if(thumb)rom.writeUInt16LE(v,pc);else w(pc,v);pc+=thumb?2:4;}
    function lit(rd,v){
        const delta=pool-(thumb?((pc+4)&~3):pc+8);
        assert.ok(delta>=0&&delta<=1020);
        op(thumb?0x4800|(rd<<8)|(delta>>>2):0xe59f0000|(rd<<12)|delta);
        w(pool,v);pool+=4;
    }
    function mem(load,size,reg,base,offset){
        if(thumb){
            assert.ok((offset>>size)<32);
            op((load?[0x7800,0x8800,0x6800]:[0x7000,0x8000,0x6000])[size]|
                ((offset>>size)<<6)|(base<<3)|reg);
        }else{
            const code=size===1?(load?0xe1d000b0:0xe1c000b0)|((offset&0xf0)<<4)|(offset&15):
                (load?0xe5900000:0xe5800000)|(size===0?0x400000:0)|offset;
            op(code|(base<<16)|(reg<<12));
        }
    }
    function branch(dest,cond=14){
        const displacement=dest-pc-(thumb?4:8);
        op(thumb?(cond===14?0xe000|((displacement>>1)&0x7ff):
            0xd000|(cond<<8)|((displacement>>1)&255)):
            (cond<<28)|0x0a000000|((displacement>>2)&0xffffff));
    }
    const write=(addr,size,value)=>{lit(address,addr);lit(val,value);mem(false,size,val,address,0);};
    const cmp=v=>op(thumb?0x2800|(val<<8)|v:0xe3500000|(val<<16)|v);
    w(0,0xea000000|((boot-8)>>2));rom[0xb2]=0x96;
    w(boot,0xe321f0df);
    if(thumb){w(boot+4,0xe59f0000);w(boot+8,0xe12fff10);w(boot+12,0x08000001+entry);}
    else w(boot+4,0xea000000|((entry-boot-12)>>2));
    const expected=[];
    for(const [i,[name,make]] of cases.entries()){
        const begin=entry+i*stride,row=36+i*7;
        pc=begin;pool=(begin+0x280+3)&~3;
        if(i===0){
            write(0x04000100,2,0x00c0fffe);  // Unrelated Timer0 IF stays pending.
            lit(address,irq);
            const poll=pc;
            mem(true,1,val,address,0);cmp(0);branch(poll,0);
            write(0x04000102,1,0);
        }
        write(compare,1,(row+1)<<8);
        lit(address,compare);
        const wait=pc;
        mem(true,1,val,address,2);cmp(row);branch(wait,1);
        write(irq,0,4); // Clear any comparator IF, not the unrelated timer IF.
        for(const [kind,value,target,stat,flag] of make(row)){
            lit(out,SINK+expected.length*WIDTH*4);
            if(kind<0)write(irq,0,value);
            else if(kind<=1)write(compare+kind,0,value);
            else write(compare,kind===2?1:2,value);
            lit(address,compare);
            for(const [slot,[size,offset]] of [[0,0],[0,1],[0,2],[1,0],[2,0]].entries()){
                mem(true,size,val,address,offset);mem(false,2,val,out,slot*4);
            }
            lit(address,irq);mem(true,1,val,address,0);mem(false,2,val,out,20);
            expected.push({name,data:[stat,target,row,(target<<8)|stat,
                (row<<16)|(target<<8)|stat,8|flag]});
        }
        branch(begin+stride);
        assert.ok(pc<begin+0x280&&pool<=begin+stride);
    }
    assert.equal(expected.length,frames);
    pc=entry+cases.length*stride;pool=(pc+0x30+3)&~3;
    lit(out,SINK+expected.length*WIDTH*4);lit(val,MARK);mem(false,2,val,out,0);
    op(thumb?0x2000|(val<<8):0xe3a00000|(val<<12));
    op(thumb?0xdf03:0xef030000);branch(pc);
    return {rom,expected};
}
const probe=`package com.gba2apk.game;
final class VCountWriteEdge {
  public static void main(String[] args){
    if(!Program.NO_CARTRIDGE)throw new AssertionError("detached only");
    Game g=new Game(new byte[0]);
    for(int i=0;i<3&&g.rw(0x02000400+${frames*WIDTH*4})!=0x7c8439da;i++)
      g.stepLogicFrame(700000);
    for(int i=0;i<${frames*WIDTH+1};i++)System.out.printf("%08x ",g.rw(0x02000400+i*4));
  }
}`;
const python=String.raw`
from pathlib import Path
import runpy,struct,sys
capture=runpy.run_path(sys.argv[1])["snapshot"]
state=capture(Path(sys.argv[2]),Path(sys.argv[3]).read_bytes())
count=int(sys.argv[4])
marker=struct.pack("<I",0x7c8439da)
p=state.find(marker)
assert p>=count*4 and state.find(marker,p+1)==-1
print(" ".join("%08x"%n for n in struct.unpack_from(f"<{count+1}I",state,p-count*4)))
`;
const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
function decode(s){
    assert.match(s,/^(?:[0-9a-f]{8} )*[0-9a-f]{8}$/);
    const a=s.split(" ").map(x=>parseInt(x,16));
    assert.equal(a.pop(),MARK,"completion signature");
    assert.equal(a.length,frames*WIDTH);
    return Array.from({length:frames},(_,i)=>{
        const row=a.slice(i*WIDTH,(i+1)*WIDTH);
        for(const j of [0,3,4])row[j]&=~2; // No HBlank assertion.
        return row;
    });
}
try{
    const p=path.join(tmp,"VCountWriteEdge.java");
    fs.writeFileSync(p,probe);
    for(const thumb of [false,true])for(const layout of [0,1]){
        const d=fs.mkdtempSync(path.join(tmp,"guest-")),cart=path.join(d,"test.gba"),
            gen=path.join(d,"generated"), cls=path.join(d,"classes"), fixtureData=fixture(thumb,layout);
        const label=(thumb?"Thumb":"ARM")+" layout="+layout;
        fs.mkdirSync(cls);fs.writeFileSync(cart,fixtureData.rom);
        if(ref){
            const native=decode(run("python3",["-c",python,"tools/tests/dma-writeonly-openbus-oracle.py",
                ref,cart,String(frames*WIDTH)]));
            fixtureData.expected.forEach(({name,data},i)=>assert.deepEqual(native[i],data,`mGBA ${label} ${name} #${i}`));
            console.log("mGBA matches: "+label);
        }
        run(process.execPath,["tools/recompiler.js",cart,"420","--profile","tools/profile-empty.json","--java-dir",gen,"--no-cartridge"]);
        fs.unlinkSync(cart);
        run(java,["-XX:-UsePerfData","-Xmx320m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
            "-source","8","-target","8","-d",cls,...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),p]);
        const actual=decode(run(java,["-XX:-UsePerfData","-Xmx120m","-cp",cls,"com.gba2apk.game.VCountWriteEdge"]));
        fixtureData.expected.forEach(({name,data},i)=>
            assert.deepEqual(actual[i],data,`Java ${label} ${name} #${i}`));
    }
    console.log(`PASS ${frames*4} original VCOUNT write-edge rows, ${frames*4*WIDTH} observations and unrelated Timer0 IF preserved`);
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
