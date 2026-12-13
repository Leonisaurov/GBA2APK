"use strict";
// Real detached ARM/Thumb guests exercise ordinary Game Pak DMA source address selection.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."), java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
if(process.argv.length>3)throw Error("usage: node detached-dma-gamepak-source-step.js [trusted-mGBA-libretro.so]");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-dma-cart-step-"));
const base=0x08000000,sink=0x02000940,mark=0x345ecb91;
// mGBA 26b7884 dma.c, GBADMAService: ordinary Game Pak sources
// advance per beat. Do not infer any EEPROM, timing, or GPIO protocol.
const DMA=0x040000d4, WRAM=0x02005000, dataOffset=0xe000, count=4, observations=6;
const values=[0x012a,0x03a1,0x0cfe,0x44ab,0x6337,0x5311,0x25d2,0x6ccd,
              0x3d6a,0x073e,0x2a86,0x339d,0x42b4,0x5bf1,0x2367,0x7d42];
const colors=values.map(v=>((v&31)<<19)|(((v>>>5)&31)<<11)|(((v>>>10)&31)<<3));
const cases=[];
for(const source of [base,0x0a000000,0x0c000000,WRAM])for(const width of [1,2])for(const mode of [0,1,2])
    cases.push({source,width,mode});
function run(cmd,args){
    const p=spawnSync(cmd,args,{cwd:root,encoding:"utf8",timeout:65000});
    if(p.error)throw p.error;
    assert.equal(p.status,0,p.stdout+p.stderr);return p.stdout.trim();
}
function fixture(thumb,layout){
    const rom=Buffer.alloc(0x10000), boot=layout?0x1c0:0xc0,
        entry=layout?(thumb?0x512:0x510):0x400, step=0x300;
    const regs=layout?[6,3,4]:[0,1,2], [io,val,out]=regs;
    const w=(at,v)=>rom.writeUInt32LE(v>>>0,at);
    let pc=entry,pool=entry+0x180;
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
    w(boot,0xe321f0df); // Disable asynchronous CPU IRQ.
    if(thumb){w(boot+4,0xe59f0000);w(boot+8,0xe12fff10);w(boot+12,base+entry+1);}
    else w(boot+4,0xea000000|((entry-boot-12)>>2));
    const result=[];
    for(const [i,{source,width,mode}] of cases.entries()){
        const begin=entry+i*step, stride=1<<width, target=sink+i*observations*4;
        pc=begin;pool=(begin+0x180+3)&~3;
        function put(address,size,value){
            lit(io,address);lit(val,value);mem(false,size,val,io,0);
        }
        if(source===WRAM){
            // Authored WRAM controls use the same value stream as the cart source.
            for(let row=0;row<values.length;row+=2)
                put(WRAM+row*2,2,values[row]|values[row+1]<<16);
        }
        const dest=target+4;
        put(target,2,0x19ca4b76);
        put(dest+count*stride,2,0xde860cb5);
        put(DMA,2,source+(source===WRAM?0:dataOffset)+12);
        put(DMA+4,2,dest);
        const control=0x8000|(width===2?0x400:0)|(mode<<7);
        put(DMA+8,2,(control<<16)|count);
         // Normalize the read view to four full word slots without reusing
        // the target range; the untouched lower and upper neighbors are read too.
        const stepMode=source===WRAM?(mode===0?1:mode===1?-1:0):1;
        const expected=[0x19ca4b76];
        for(let n=0;n<count;n++){
            const index=6+n*(stride/2)*stepMode;
            expected.push(width===2?values[index]|values[index+1]<<16:values[index]);
        }
        expected.push(0xde860cb5);
        const reads=[[2,target],...Array.from({length:count},(_,n)=>[width,dest+n*stride]),[2,dest+count*stride]];
        for(const [j,[size,offset]] of reads.entries()){
            lit(io,offset);
            mem(true,size,val,io,0);
            lit(io,0x02010000+i*observations*4+j*4);mem(false,2,val,io,0);
        }
        result.push(expected);
        branch(begin+step);
        assert.ok(pc<begin+0x180&&pool<=begin+step);
    }
    pc=entry+cases.length*step;pool=(pc+0x30+3)&~3;
    lit(out,0x02010000+cases.length*observations*4);lit(val,mark);mem(false,2,val,out,0);
    op(thumb?0x2000|(val<<8):0xe3a00000|(val<<12));
    op(thumb?0xdf03:0xef030000);branch(pc);
    return {rom,result,entry,step};
}
const probe=(f,thumb)=>`package com.gba2apk.game;
final class GamePakDmaSourceStep {
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge still present");
        int[] colors=new int[]{${colors.join(",")}};
        int[] windows=new int[]{${cases.map(c=>c.source).join(",")}};
        for(int n=0;n<windows.length;n++){
            Game g=new Game(new byte[0]);
            int start=${base+f.entry}+n*${f.step},end=start+${f.step};
            g.psr(${thumb?0x3f:0x1f});g.R[15]=start;
            if(windows[n]!=${WRAM} && (args.length==0 || n!=0))
                g.beginPaletteCopy(windows[n]+${dataOffset},end,colors);
            for(int i=0;g.R[15]!=end&&i<96;i++){
                int key=(g.R[15]&~1)|${Number(thumb)};
                if(Program.run(g,key)<=0)throw new AssertionError("unemitted block at "+Integer.toHexString(key));
            }
            if(g.R[15]!=end)throw new AssertionError("wrong guest return");
            for(int k=0;k<${observations};k++)System.out.printf("%08x ",g.rw(0x02010000+(n*${observations}+k)*4));
        }
        System.out.printf("%08x ",${mark});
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
    for(const layout of [0,1])for(const thumb of [false,true]){
        const d=fs.mkdtempSync(path.join(tmp,"guest-")),cart=path.join(d,"guest.gba"),
            gen=path.join(d,"generated"), classes=path.join(d,"classes"),f=fixture(thumb,layout);
        const label=`${thumb?"Thumb":"ARM"} layout=${layout}`;
        const p=path.join(d,"GamePakDmaSourceStep.java");
        fs.writeFileSync(p,probe(f,thumb));fs.mkdirSync(classes);fs.writeFileSync(cart,f.rom);
        if(oracle){
            const reference=run("python3",["-c",python,"tools/tests/dma-writeonly-openbus-oracle.py",
                oracle,cart,String(cases.length*observations)]);
            assert.deepEqual(decode(reference),f.result,"mGBA "+label);
            console.log("mGBA matches: "+label);
        }
        run(process.execPath,["tools/recompiler.js",cart,"800","--profile","tools/profile-empty.json",
            "--java-dir",gen,"--no-cartridge","--audit",path.join(d,"report.json")]);
        fs.unlinkSync(cart);
        run(java,["-XX:-UsePerfData","-Xmx320m","-XX:ActiveProcessorCount=1",
            "-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8","-d",classes,
            ...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),p]);
        const actual=decode(run(java,["-XX:-UsePerfData","-Xmx120m","-cp",classes,
            "com.gba2apk.game.GamePakDmaSourceStep"]));
        for(const [i,expected] of f.result.entries())
            assert.deepEqual(actual[i],expected,`${label} write #${i}: ${JSON.stringify(cases[i])}`);
        if(layout===0&&!thumb){
            const negative=spawnSync(java,["-XX:-UsePerfData","-Xmx120m","-cp",classes,
                "com.gba2apk.game.GamePakDmaSourceStep","omit typed palette"],{encoding:"utf8",timeout:65000});
            if(negative.error)throw negative.error;
            assert.equal(negative.status,1,"unproved cartridge read must stop");
            assert.match(negative.stderr,/lectura de cartucho no traducida/,"unchanged ROM-less rejection");
            console.log("Missing typed resource rejected before the guest reaches its mailbox.");
        }
    }
    console.log(`PASS ${cases.length*4} DMA source-step sequences, ${cases.length*observations*4} observations, all waitstate windows, WRAM controls and unchanged neighbors.`);
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
