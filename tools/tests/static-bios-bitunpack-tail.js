"use strict";

// Original ARM/Thumb SWI 0x10 with source and descriptor owned by the ROM.
// Test both discarded tails and tails following complete 32-bit writes.
// Optional independent HLE: pass the path to a trusted mGBA libretro core.
const assert=require("node:assert/strict"), fs=require("node:fs"), os=require("node:os"),
    path=require("node:path"), {spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."), java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java", oracle=process.argv[2]&&path.resolve(process.argv[2]);
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-bitunpack-static-"));
const {inspect}=require("../bios-visual-lowering");
const MARK=0x7c592ab1, GUARD=0x13579bdf;
function run(cmd,args){
    const r=spawnSync(cmd,args,{cwd:root,timeout:45000,encoding:"utf8"});
    if(r.error)throw r.error;
    assert.equal(r.status,0,r.stdout+r.stderr);
    return r.stdout.trim();
}
function fixture(thumb,swap,{srcWidth,dstWidth,bias,bytes},destOverride){
    const source=swap?0x955:0x851,descriptor=swap?0x78c:0x6e0,
        src=0x08000000+source, info=0x08000000+descriptor,
        dst=destOverride??(swap?0x020025d0:0x030019a0),sink=0x02000400,rom=Buffer.alloc(0x40100);
    const boot=swap?0x200:0xc0,thumbEntry=swap?0x362:0x2a0,post=0x400,pool=0x500;
    let pc=boot,lp=pool,swi,sourceLiteral,destLiteral,infoLiteral;
    const w=(at,v)=>rom.writeUInt32LE(v>>>0,at),ins=v=>{w(pc,v);pc+=4;};
    const ldr=(reg,val)=>{const at=lp;ins(0xe59f0000|(reg<<12)|(lp-pc-8));w(lp,val);lp+=4;return at;};
    const store=(base,reg,offset)=>ins((offset<0?0xe5000000:0xe5800000)|(base<<16)|(reg<<12)|Math.abs(offset));
    const load=(base,reg,offset)=>ins((offset<0?0xe5100000:0xe5900000)|(base<<16)|(reg<<12)|Math.abs(offset));
    w(0,0xea000000|((boot-8)>>2));rom[0xb2]=0x96;
    ins(0xe321f09f); // System mode, IRQ/FIQ disabled.
    ldr(4,sink);ldr(5,dst);ldr(3,GUARD);
    for(const offset of [-4,0,4,8,12,16])store(5,3,offset);
    if(thumb){
        ldr(3,0x08000001+thumbEntry);ins(0xe12fff13);
        pc=thumbEntry;
        let thPool=(thumbEntry+30)&~3;
        const half=v=>{rom.writeUInt16LE(v,pc);pc+=2;};
        const tl=(reg,v)=>{
            const at=thPool;half(0x4800|(reg<<8)|((at-((pc+4)&~3))>>2));w(at,v);thPool+=4;return at;
        };
        sourceLiteral=tl(0,src);destLiteral=tl(1,dst);infoLiteral=tl(2,info);
        swi=pc;half(0xdf10);
        tl(3,0x08000000+post);half(0x4718);
    }else{
        sourceLiteral=ldr(0,src);destLiteral=ldr(1,dst);infoLiteral=ldr(2,info);
        swi=pc;ins(0xef100000);
        ins(0xea000000|((post-pc-8)>>2));
    }
    pc=post;
    ldr(5,dst);
    for(const [from,to] of [[-4,0],[8,4],[16,8],[0,0x3c],[4,0x40],[12,0x44]]){
        load(5,3,from);store(4,3,to);
    }
    store(4,0,12);store(4,1,16);store(4,2,0x48);
    ldr(3,MARK);store(4,3,20);ins(0xe3a03000);ins(0xef030000);ins(0xeafffffe);
    Buffer.from(bytes).copy(rom,source);
    rom.writeUInt16LE(bytes.length,descriptor);rom[descriptor+2]=srcWidth;rom[descriptor+3]=dstWidth;
    w(descriptor+4,bias);
    return {rom,src,dst,info,source,descriptor,swi,sourceLiteral,destLiteral,infoLiteral};
}
const cases=[
    {srcWidth:8,dstWidth:8,bias:0,bytes:[0x5d]},
    {srcWidth:8,dstWidth:8,bias:0,bytes:[0x5d,0x81,0xa4]},
    {srcWidth:8,dstWidth:8,bias:0,bytes:[0x5d,0x81,0xa4,0xd2,0xe3]},
    {srcWidth:8,dstWidth:8,bias:0,bytes:[0x5d,0x81,0xa4,0xd2,0xe3,0x77,0x69]},
    {srcWidth:4,dstWidth:8,bias:0x30,bytes:[0x59,0x87,0x34]},
    {srcWidth:2,dstWidth:4,bias:0x80000003,bytes:[0x8a]},
    {srcWidth:1,dstWidth:4,bias:3,bytes:[0xa6,0x51]}
];
function expected({srcWidth,dstWidth,bias,bytes}){
    // Accumulate individual fields in a big integer, then split complete words.
    // Integer division below discards only the final incomplete output word.
    let bits=0n, offset=0n;
    const mask=(1<<srcWidth)-1;
    for(const b of bytes)for(let bit=0;bit<8;bit+=srcWidth){
        const n=(b>>bit)&mask;
        bits|=BigInt(n+((n||(bias>>>31))?(bias&0x7fffffff):0))<<offset;
        offset+=BigInt(dstWidth);
    }
    return Array.from({length:Number(offset/32n)},(_,i)=>Number((bits>>BigInt(32*i))&0xffffffffn));
}
const javaSource=`
package com.gba2apk.game;
final class UnpackProbe {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected detached AOT");
        Game game=new Game(new byte[0]);
        int src=Integer.parseInt(args[0],16), dst=Integer.parseInt(args[1],16),
            info=Integer.parseInt(args[2],16);
        game.stepLogicFrame(512);
        for(int off:new int[]{0,4,8,12,16,20,0x3c,0x40,0x44,0x48})
            System.out.printf("%08x ",game.rw(0x02000400+off));
        for(int reg=0;reg<3;reg++){
            Game denied=new Game(new byte[0]);
            denied.ww(dst,0x13579bdf);
            denied.R[0]=src;denied.R[1]=dst;denied.R[2]=info;
            denied.R[reg]+=4;
            int[] expected=denied.R.clone();
            try{NativeBiosVisual.apply0(denied);throw new AssertionError("foreign tuple admitted");}
            catch(IllegalStateException ex){
                if(!java.util.Arrays.equals(expected,denied.R)||denied.rw(dst)!=0x13579bdf)
                    throw new AssertionError("foreign tuple had side effects");
            }
        }
    }
}
`;
function sources(dir){return fs.readdirSync(dir).filter(n=>n.endsWith(".java")).map(n=>path.join(dir,n));}

const hex=n=>(n>>>0).toString(16).padStart(8,"0");
function changed(f,fn){const b=Buffer.from(f.rom);fn(b);return b;}
try{
    const probe=path.join(temp,"UnpackProbe.java");
    fs.writeFileSync(probe,javaSource);
    const jvm=["-Xmx320m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8"];
    for(const thumb of [false,true])for(const swap of [false,true])for(const [idx,c] of cases.entries()){
        const d=fs.mkdtempSync(path.join(temp,"case-")),cart=path.join(d,"synth.gba"),
            out=path.join(d,"generated"), classes=path.join(d,"classes");
        const f=fixture(thumb,swap,c),words=expected(c),outBytes=words.length*4,
            partial=(c.bytes.length*c.dstWidth/c.srcWidth)%4!==0;
        const plan=inspect(f.rom,f.swi,thumb);
        assert(plan,"positive static ownership: "+thumb+"/"+swap+"/"+idx);
        assert.equal(plan.sourceEnd,f.src+c.bytes.length,"the discarded source tail still belongs to the asset");
        assert.equal(plan.destEnd,f.dst+outBytes,"R1 advances by complete words only");
        assert.equal(!!plan.bitPackPartial,partial);
        const packed=Buffer.alloc(outBytes);
        words.forEach((w,i)=>packed.writeUInt32LE(w,4*i));
        assert.deepEqual(Buffer.from(plan.data),packed);
        fs.mkdirSync(classes);fs.writeFileSync(cart,f.rom);
        const answer=[GUARD,GUARD,GUARD,f.src+c.bytes.length,f.dst+outBytes,MARK,
            words[0]??GUARD,words[1]??GUARD,GUARD,f.info].map(hex).join(" ");
        if(oracle)assert.equal(run("python3",["java/tests/holdout/snapshot_mgba.py",oracle,cart]),answer,
            "mGBA "+thumb+"/"+swap+"/"+idx);
        run(process.execPath,["tools/recompiler.js",cart,"160","--profile","tools/profile-empty.json",
            "--java-dir",out,"--no-cartridge","--bios-visual"]);
        fs.unlinkSync(cart);
        const asset=fs.readFileSync(path.join(out,"NativeBiosVisual.java"),"utf8");
        assert.equal(asset.includes("installBitPackPartial(g,"),partial,"partial word-only handler; full-word path unchanged");
        run(java,[...jvm,"-d",classes,...sources(out),...sources(path.join(root,"java/src/com/gba2apk/game")),probe]);
        assert.equal(run(java,["-Xmx120m","-cp",classes,"com.gba2apk.game.UnpackProbe",...[f.src,f.dst,f.info].map(hex)]),answer,
            "JVM "+thumb+"/"+swap+"/"+idx);
    }
    for(const thumb of [false,true])for(const swap of [false,true]){
        const f=fixture(thumb,swap,cases[3]),check=b=>assert.equal(inspect(b,f.swi,thumb),null);
        check(changed(f,b=>b.writeUInt32LE(f.info-5,f.sourceLiteral))); // Only the discarded tail crosses the descriptor.
        check(changed(f,b=>b.writeUInt32LE(0x08000000+f.sourceLiteral-5,f.sourceLiteral)));
        check(changed(f,b=>{b.writeUInt32LE(1,f.descriptor+4);b[f.source+6]=255;})); // Bias overflows only in discarded fields.
        check(changed(f,b=>b.writeUInt32LE(f.info+1,f.infoLiteral)));
        check(changed(f,b=>b.writeUInt32LE(f.dst+2,f.destLiteral)));
        check(f.rom.subarray(0,f.source+cases[3].bytes.length-1));
        const edge=fixture(thumb,swap,cases[3],0x0203fffc),partial=inspect(edge.rom,edge.swi,thumb);
        assert(partial&&partial.destEnd===0x02040000);
        assert.equal(inspect(changed(edge,b=>b.writeUInt16LE(8,edge.descriptor)),edge.swi,thumb),null);
    }
    console.log("ROM BitUnPack: 24 partial and four whole-word detached calls, 84 live tuple refusals, "+
        "28 static ownership refusals and four successful exact boundary plans"+(oracle?"; mGBA matches all 28 calls.":"."));
}finally{fs.rmSync(temp,{recursive:true,force:true});}
