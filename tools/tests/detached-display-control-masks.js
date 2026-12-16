"use strict";
// Original ARM/Thumb guests. Model only the readable display control masks;
// rendering, write-only controls and timing are independent.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."), java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
if(process.argv.length>3)throw Error("usage: node detached-display-control-masks.js [trusted-mGBA-libretro.so]");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-display-mask-"));
const base=0x08000000,sink=0x02000400,mark=0x6d824f17;
const pairs=[
    [0x00,0xfff7,0xffff],  // DISPCNT bit 3 is read-only; stock mirrors full GREENSWP latch.
    [0x08,0xdfff,0xdfff],  // text background controls: no overflow bit
    [0x0c,0xffff,0xffff],  // affine controls: overflow bit remains readable
    [0x48,0x3f3f,0x3f3f],  // window masks
    [0x50,0x3fff,0x1f1f],  // blend targets and separately clamped coefficients
];
const writes=[
    [2,0,0xffffffff],[0,0,0xc7],[0,1,0x2d],[0,2,0xe2],
    [0,3,0xef],[1,0,0xefe9],[1,2,0x8fb7],[2,0,0xe0e0e0e0],
    [0,1,0xa0],[0,3,0xa0],[1,0,0x12b1],[1,2,0x129e],
    [2,0,0x10101234],[2,0,0xffffffff],
];
// Walk every bit across both halfwords of each BGCNT pair. An
// isolated set and isolated clear distinguish wrong masks from stale
// storage, including the BG0/1 reserved bit versus BG2/3 affine overflow.
const bgWalking=[];
for(let bit=0;bit<16;bit++){
    const stripe=(1<<bit)|(1<<(16+((bit+7)&15)));
    bgWalking.push([2,0,stripe>>>0],[2,0,(~stripe)>>>0]);
}
bgWalking.push([2,0,0xffffffff]); // Restore the all-ones backing-mask witness.
const cases=pairs.flatMap((pair,i)=>(
    i===1||i===2 ? writes.concat(bgWalking) : writes
).map(w=>({pair,i,w})));
const reads=[[0,0],[0,1],[0,2],[0,3],[1,0],[1,2],[2,0],[1,-1]];

function run(cmd,args){
    const p=spawnSync(cmd,args,{cwd:root,encoding:"utf8",timeout:65000});
    if(p.error)throw p.error;
    assert.equal(p.status,0,p.stdout+p.stderr);return p.stdout.trim();
}
function fixture(thumb,layout){
    const rom=Buffer.alloc(0x8000), boot=layout?0x1c0:0xc0,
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
    w(boot,0xe321f0df); // Only the display register read contract is sampled.
    if(thumb){w(boot+4,0xe59f0000);w(boot+8,0xe12fff10);w(boot+12,base+entry+1);}
    else w(boot+4,0xea000000|((entry-boot-12)>>2));
    const result=[];
    const model=new Uint16Array(pairs.length*2);
    model[0]=layout?0x0081:0x0080;
    for(const [row,c] of cases.entries()){
        const {pair:[off,maskLo,maskHi],i,w:[width,lane,value]}=c;
        const begin=entry+row*step;
        pc=begin;pool=(begin+0x90+3)&~3;
        lit(io,0x04000000);
        if(row===0){lit(val,model[0]);mem(false,1,val,io,0);}
        lit(io,0x04000000+off);lit(out,sink+row*reads.length*4);
        lit(val,value);mem(false,width,val,io,lane);
        const cell=2*i+(lane>>>1);
        if(width===2){model[cell]=value;model[cell+1]=value>>>16;}
        if(width===1)model[cell]=value;
        if(width===0){
            const shift=(lane&1)*8;
            model[cell]=(model[cell]&~(255<<shift))|((value&255)<<shift);
        }
        model[2*i]&=maskLo;model[2*i+1]&=maskHi;
        const lo=model[2*i],hi=model[2*i+1];
        for(const [j,[size,offset]] of reads.entries()){
            if(offset<0){lit(io,0x04000000);mem(true,size,val,io,0);}
            else mem(true,size,val,io,offset);
            mem(false,2,val,out,j*4);
        }
        result.push([lo&255,lo>>>8,hi&255,hi>>>8,lo,hi,((hi<<16)|lo)>>>0,model[0]]);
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
final class DisplayControlMasks {
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge still present");
        Game g=new Game(new byte[0]);
        g.stepLogicFrame(50000);
        for(int i=0;i<${cases.length*reads.length+1};i++)System.out.printf("%08x ",g.rw(0x02000400+i*4));
        final int[] ranges={0x00,0x08,0x0c,0x48,0x50};
        final int[] masks={0xfffffff7,0xdfffdfff,0xffffffff,0x3f3f3f3f,0x1f1f3fff};
        for(int j=0;j<ranges.length;j++){
            int a=0x04000000+ranges[j];
            for(int k=0;k<4;k++){
                int off=ranges[j]+k;
                if((g.io[off]&255)!=((masks[j]>>>(8*k))&255))
                    throw new AssertionError("fixture-final backing mask "+off);
                g.io[off]=(byte)0xff;
            }
            if(g.rw(a)!=masks[j])throw new AssertionError("stale earlier checkpoint masks "+a);
        }


    }
}`;
const python=String.raw`
from pathlib import Path
import runpy,struct,sys
capture=runpy.run_path(sys.argv[1])["snapshot"]
state=capture(Path(sys.argv[2]),Path(sys.argv[3]).read_bytes())
count=int(sys.argv[4])
marker=struct.pack("<I",0x6d824f17)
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
    return cases.map((_,i)=>words.slice(i*reads.length,(i+1)*reads.length));
}
try {
    const p=path.join(tmp,"DisplayControlMasks.java");
    fs.writeFileSync(p,probe);
    for(const layout of [0,1])for(const thumb of [false,true]){
        const d=fs.mkdtempSync(path.join(tmp,"guest-")),cart=path.join(d,"guest.gba"),
            gen=path.join(d,"generated"), classes=path.join(d,"classes"),f=fixture(thumb,layout);
        const label=`${thumb?"Thumb":"ARM"} layout=${layout}`;
        fs.mkdirSync(classes);fs.writeFileSync(cart,f.rom);
        if(oracle){
            const reference=run("python3",["-c",python,"tools/tests/dma-writeonly-openbus-oracle.py",
                oracle,cart,String(cases.length*reads.length)]);
            assert.deepEqual(decode(reference),f.result,"mGBA "+label);
            console.log("mGBA matches: "+label);
        }
        run(process.execPath,["tools/recompiler.js",cart,"480","--profile","tools/profile-empty.json",
            "--java-dir",gen,"--no-cartridge","--audit",path.join(d,"audit.json")]);
        const audit=JSON.parse(fs.readFileSync(path.join(d,"audit.json"),"utf8"));
        assert.equal(audit.budgetReached,false,label+" audit budget");
        for(const field of ["missingStaticEdges","unresolvedIndirect","externalDirectEdges","unloweredSites"])
            assert.equal(audit.findings[field],0,label+" audit "+field);
        fs.unlinkSync(cart);
        run(java,["-XX:-UsePerfData","-Xmx320m","-XX:ActiveProcessorCount=1",
            "-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8","-d",classes,
            ...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),p]);
        const actual=decode(run(java,["-XX:-UsePerfData","-Xmx120m","-cp",classes,
            "com.gba2apk.game.DisplayControlMasks"]));
        for(const [i,expected] of f.result.entries())
            assert.deepEqual(actual[i],expected,`${label} write #${i}: ${JSON.stringify(cases[i])}`);
    }
    console.log(`PASS ${cases.length*4} display-control guest writes, ${cases.length*reads.length*4} byte/halfword/word observations and DISPCNT guards.`);
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
