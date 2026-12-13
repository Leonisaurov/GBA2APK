"use strict";
// Real detached ARM/Thumb guests exercise FIFO special DMA source progression.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."), java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
if(process.argv.length>3)throw Error("usage: node detached-fifo-cart-source-step.js [trusted-mGBA-libretro.so]");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-fifo-cart-source-step-"));
const base=0x08000000,sink=0x02000940,mark=0x345ecb91;
// mGBA 26b7884 src/gba/dma.c and pinned save format. Data words
// and the next source below are captured after one completed refill.
const sourceRam=0x02002000, dataOffset=0xe000, observations=8;
const values=Array.from({length:32},(_,i)=>(0x175d+i*1657+((i%3)<<7))&0x7fff);
const pcmWords=Array.from({length:16},(_,i)=>values[2*i]|values[2*i+1]<<16);
const colors=values.map(v=>((v&31)<<19)|(((v>>>5)&31)<<11)|(((v>>>10)&31)<<3));
const cases=[];
for(const source of [0x08000000,0x0a000000,0x0c000000,sourceRam])
    for(const fifo of [0,1])for(const mode of [0,1,2])cases.push({source,fifo,mode});
function run(cmd,args){
    const p=spawnSync(cmd,args,{cwd:root,encoding:"utf8",timeout:65000});
    if(p.error)throw p.error;
    assert.equal(p.status,0,p.stdout+p.stderr);return p.stdout.trim();
}
function fixture(thumb,layout){
    const rom=Buffer.alloc(0x10000), boot=layout?0x1c0:0xc0,
        entry=layout?(thumb?0x512:0x510):0x400, step=0x360;
    const regs=layout?[6,3,4]:[0,1,2], [io,val,out]=regs;
    const w=(at,v)=>rom.writeUInt32LE(v>>>0,at);
    let pc=entry,pool=entry+0x200;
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
    values.forEach((v,i)=>rom.writeUInt16LE(v,dataOffset+2*i));
    w(0,0xea000000|((boot-8)>>2));rom[0xb2]=0x96;
    w(boot,0xe321f0df); // Disable CPU IRQ; no external wake source.
    if(thumb){w(boot+4,0xe59f0000);w(boot+8,0xe12fff10);w(boot+12,base+entry+1);}
    else w(boot+4,0xea000000|((entry-boot-12)>>2));
    const result=[];
    for(const [i,{source,fifo,mode}] of cases.entries()){
        const begin=entry+i*step, ioBase=0x04000000,dma=fifo+1;
        pc=begin;pool=(begin+0x200+3)&~3;
        lit(out,sink);
        function put(addr,size,v){
            lit(io,addr);lit(val,v);mem(false,size,val,io,0);
        }
        const timer=ioBase+0x100+4*fifo, regs=ioBase+0xb0+12*dma, dst=ioBase+0xa0+4*fifo, irq=ioBase+0x202;
        const route=(0x300<<(4*fifo))|(fifo<<(10+4*fifo)), control=0xf440|(mode<<7);
        const start=source+(source===sourceRam?0:dataOffset)+16;
        put(ioBase+0x84,1,0x80);
        put(ioBase+0x82,1,route|0x8800);
        put(irq,1,0xffff);
        if(source===sourceRam)for(let i=0;i<pcmWords.length;i++)put(source+4*i,2,pcmWords[i]);
        put(regs,2,start);put(regs+4,2,dst);put(regs+8,2,(control<<16)|4);
        put(timer,2,0x0082fffe); // Poll the IRQ rather than matching absolute cycles.
        lit(io,irq);lit(7,1<<(8+dma));
        const loop=pc;mem(true,1,val,io,0);
        op(thumb?(0x4238|val):(0xe1100007|(val<<16)));
        op(thumb?(0xd000|(((loop-pc-4)>>1)&255)):(0x0a000000|(((loop-pc-8)>>2)&0xffffff)));
        put(timer+2,1,0); // Capture before the next period consumes any FIFO words.
        for(const [j,a] of [irq,regs+10,ioBase+0x82].entries()){
            lit(io,a);mem(true,1,val,io,0);mem(false,2,val,out,j*4);
        }
        const stride=source===sourceRam?(mode===0?1:mode===1?-1:0):1;
        result.push([1<<(8+dma),control&0x7fff,route,start+16*stride,
            ...Array.from({length:4},(_,n)=>pcmWords[4+n*stride])]);
        lit(out,sink+12);lit(val,mark);mem(false,2,val,out,0);
        op(thumb?0x2000|(val<<8):0xe3a00000|(val<<12));
        op(thumb?0xdf03:0xef030000);
        branch(pc);
        assert.ok(pc<begin+0x200&&pool<=begin+step);
    }
    return {rom,result,entry,step,boot};
}
const probe=(f,thumb)=>`package com.gba2apk.game;
final class FifoCartSourceStep {
    public static void main(String[] args)throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge still present");
        int[] colors=new int[]{${colors.join(",")}};
        int[] windows=new int[]{${cases.map(c=>c.source).join(",")}};
        int[] fifos=new int[]{${cases.map(c=>c.fifo).join(",")}};
        java.lang.reflect.Field q=Game.class.getDeclaredField("soundFifo"), h=Game.class.getDeclaredField("afHead"),
            t=Game.class.getDeclaredField("afTail");
        q.setAccessible(true);h.setAccessible(true);t.setAccessible(true);
        for(int row=0;row<windows.length;row++){
            Game g=new Game(new byte[0]);
            g.psr(${thumb?0xff:0xdf});g.R[15]=${base+f.entry}+row*${f.step};
            if(windows[row]!=${sourceRam} && (args.length==0||row!=0))
                g.beginPaletteCopy(windows[row]+${dataOffset},0x080000c0,colors);
            g.stepLogicFrame(9000);
            for(int i=0;i<3;i++)System.out.printf("%08x ",g.rw(${sink}+i*4));
            int fifo=fifos[row];
            System.out.printf("%08x ",g.dmaSrc[fifo+1]);
            if(((int[])h.get(g))[fifo]!=4||((int[])t.get(g))[fifo]!=0)
                throw new AssertionError("expected one untouched FIFO refill");
            for(int i=0;i<4;i++)System.out.printf("%08x ",((int[][])q.get(g))[fifo][i]);
            System.out.printf("%08x%n",g.rw(${sink}+12));
        }
    }
}`;
const python=String.raw`
from pathlib import Path
import runpy,struct,sys
capture=runpy.run_path(sys.argv[1])["snapshot"]
state=capture(Path(sys.argv[2]),Path(sys.argv[3]).read_bytes())
fifo=int(sys.argv[4])
marker=struct.pack("<I",0x345ecb91)
pos=state.find(marker)
assert pos>=12 and state.find(marker,pos+1)==-1, "unique guest completion marker"
assert len(state)>=0x61000 and struct.unpack_from("<I",state)[0]==0x01000007, "unexpected mGBA state shape"
mail=struct.unpack_from("<3I",state,pos-12)
src,=struct.unpack_from("<I",state,0x260+0x10*fifo)
words=struct.unpack_from("<4I",state,0x18c+32*fifo)
print(" ".join("%08x"%n for n in (*mail,src,*words,0x345ecb91)))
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
    for(const layout of [0,1])for(const thumb of [false,true]){
        const d=fs.mkdtempSync(path.join(tmp,"guest-")),cart=path.join(d,"guest.gba"),
            gen=path.join(d,"generated"), classes=path.join(d,"classes"),f=fixture(thumb,layout);
        const label=`${thumb?"Thumb":"ARM"} layout=${layout}`;
        const p=path.join(d,"FifoCartSourceStep.java"),profile=path.join(d,"profile.json");
        const seeds=cases.map((_,i)=>base+f.entry+i*f.step+Number(thumb));
        fs.writeFileSync(p,probe(f,thumb));
        fs.writeFileSync(profile,JSON.stringify({seeds,relocations:[]}));
        fs.mkdirSync(classes);
        if(oracle){
            for(const [i,expected] of f.result.entries()){
                const next=f.entry+i*f.step, cold=Buffer.from(f.rom);
                if(thumb)cold.writeUInt32LE(base+next+1,f.boot+12);
                else cold.writeUInt32LE((0xea000000|((next-f.boot-12)>>2))>>>0,f.boot+4);
                fs.writeFileSync(cart,cold);
                const reference=run("python3",["-c",python,"tools/tests/dma-writeonly-openbus-oracle.py",
                    oracle,cart,String(cases[i].fifo)]);
                assert.deepEqual(decode(reference),expected,`mGBA ${label} row ${i}`);
            }
            console.log("mGBA matches cold starts: "+label);
        }
        fs.writeFileSync(cart,f.rom);
        run(process.execPath,["tools/recompiler.js",cart,"800","--profile",profile,
            "--java-dir",gen,"--no-cartridge","--audit",path.join(d,"report.json")]);
        fs.unlinkSync(cart);
        run(java,["-XX:-UsePerfData","-Xmx320m","-XX:ActiveProcessorCount=1",
            "-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8","-d",classes,
            ...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),p]);
        const actual=run(java,["-XX:-UsePerfData","-Xmx120m","-cp",classes,
            "com.gba2apk.game.FifoCartSourceStep"]).split(/ *\n/).map(row=>decode(row));
        for(const [i,expected] of f.result.entries())
            assert.deepEqual(actual[i],expected,`${label} row ${i}: ${JSON.stringify(cases[i])}`);
        if(layout===0&&!thumb){
            const negative=spawnSync(java,["-XX:-UsePerfData","-Xmx120m","-cp",classes,
                "com.gba2apk.game.FifoCartSourceStep","omit typed palette"],{encoding:"utf8",timeout:65000});
            if(negative.error)throw negative.error;
            assert.equal(negative.status,1,"unknown cartridge source must stop instead of reading unproved bytes");
            assert.match(negative.stderr,/lectura de cartucho no traducida/);
            console.log("Missing typed source remains a detached rejection.");
        }
    }
    console.log(`PASS ${cases.length*4} fifo-cart-source-step sequences, ${cases.length*observations*4} observations, four FIFO words and source cursor, no waveform/timing claim.`);
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
