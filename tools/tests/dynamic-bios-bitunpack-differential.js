"use strict";

// Original ARM/Thumb SWI 0x10 with a descriptor in guest WRAM.
// Optional independent HLE: pass the path to a trusted mGBA libretro core.
const assert=require("node:assert/strict"), fs=require("node:fs"), os=require("node:os"),
    path=require("node:path"), {spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."), java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java", oracle=process.argv[2]&&path.resolve(process.argv[2]);
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-bitunpack-"));
const MARK=0x7c592ab1, GUARD=0x13579bdf;
function run(cmd,args){
    const r=spawnSync(cmd,args,{cwd:root,timeout:45000,encoding:"utf8"});
    if(r.error)throw r.error;
    assert.equal(r.status,0,r.stdout+r.stderr);
    return r.stdout.trim();
}
function fixture(thumb,swap,{srcWidth,dstWidth,bias,bytes}){
    const src=swap?0x03001221:0x02001731, dst=swap?0x020025d0:0x030019a0,
        info=swap?0x02002770:0x03001de0, sink=0x02000400, rom=Buffer.alloc(0x40100);
    const boot=swap?0x240:0xc0, thumbEntry=0x362, post=0x400, pool=0x500;
    let pc=boot, lp=pool;
    const w=(at,v)=>rom.writeUInt32LE(v>>>0,at), ins=v=>{w(pc,v);pc+=4;};
    const ldr=(reg,val)=>{ins(0xe59f0000|(reg<<12)|(lp-pc-8));w(lp,val);lp+=4;};
    const store=(base,reg,offset)=>ins((offset<0?0xe5000000:0xe5800000)|(base<<16)|(reg<<12)|Math.abs(offset));
    const load=(base,reg,offset)=>ins((offset<0?0xe5100000:0xe5900000)|(base<<16)|(reg<<12)|Math.abs(offset));
    w(0,0xea000000|((boot-8)>>2)); rom[0xb2]=0x96;
    ins(0xe321f09f); // System mode, IRQ/FIQ disabled.
    ldr(0,src); ldr(1,dst); ldr(2,info); ldr(4,sink);
    ldr(3,bytes.length|(srcWidth<<16)|(dstWidth<<24)); store(2,3,0);
    ldr(3,bias); store(2,3,4);
    bytes.forEach((b,i)=>{ins(0xe3a03000|b); ins(0xe5c03000|i);});
    ldr(3,GUARD);
    for(const offset of [-4,0,4,8,12,16])store(1,3,offset);
    if(thumb){
        ldr(3,0x08000001+thumbEntry); ins(0xe12fff13);
        [0xdf10,0x4b00,0x4718].forEach((op,i)=>rom.writeUInt16LE(op,thumbEntry+2*i));
        w(thumbEntry+6,0x08000000+post);
    } else {
        ins(0xef100000);
        ins(0xea000000|((post-pc-8)>>2));
    }
    pc=post;
    ldr(5,dst);
    for(const [from,to] of [[-4,0],[8,4],[16,8],[0,0x3c],[4,0x40],[12,0x44]]){
        load(5,3,from); store(4,3,to);
    }
    store(4,0,12);store(4,1,16);ldr(3,MARK);store(4,3,20);
    ins(0xe3a03000);ins(0xef030000);ins(0xeafffffe);
    return {rom,src,dst,info};
}
const cases=[
    {srcWidth:1,dstWidth:4,bias:3,bytes:[0xa6,0x51]},
    {srcWidth:2,dstWidth:8,bias:0x80000030,bytes:[0xe4,0x1b]},
    {srcWidth:4,dstWidth:16,bias:0x240,bytes:[0x50,0x93]},
    {srcWidth:8,dstWidth:32,bias:0x80000017,bytes:[0,0xff]},
    ...[1,2,3,5,6,7].map(n=>({srcWidth:8,dstWidth:8,bias:0,
        bytes:[0x5d,0x81,0xa4,0xd2,0xe3,0x77,0x69].slice(0,n)})),
    {srcWidth:4,dstWidth:8,bias:0x30,bytes:[0x59,0x87,0x34]},
    {srcWidth:2,dstWidth:4,bias:0x80000003,bytes:[0x8a]},
    {srcWidth:2,dstWidth:2,bias:1,bytes:[0x54,0x11,0x22,0x40,0xc6,0x39,0xea,0x00],reject:"valor"}
];
function expected({srcWidth,dstWidth,bias,bytes}){
    // Accumulate individual fields in a big integer, then split complete words.
    // Unmasked addition is the HLE observation for the diagnostic overflow case.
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
    static int raw(Game g,int base,int off){
        byte[] b=base==3?g.iwram:g.ewram;
        return (b[off]&255)|((b[off+1]&255)<<8)|((b[off+2]&255)<<16)|((b[off+3]&255)<<24);
    }
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected detached AOT");
        Game game=new Game(new byte[0]);
        try { game.stepLogicFrame(256); }
        catch(IllegalStateException e){
            System.out.print(e.getMessage()+"\\n");
            int to=Integer.parseInt(args[0],16);
            for(int off=-4;off<=16;off+=4)
                if(raw(game,to>>>24,(to&0xffffff)+off)!=0x13579bdf)
                    throw new AssertionError("refusal already changed destination "+off);
            for(int i=0;i<3;i++)if(game.R[i]!=Integer.parseInt(args[i+1],16))
                throw new AssertionError("refusal already changed R"+i);
            if(raw(game,2,0x414)!=0)throw new AssertionError("guest continued after refusal");
            return;
        }
        for(int off:new int[]{0,4,8,12,16,20,0x3c,0x40,0x44,0x48})
            System.out.printf("%08x ",raw(game,2,0x400+off));
    }
}
`;
function sources(dir){return fs.readdirSync(dir).filter(n=>n.endsWith(".java")).map(n=>path.join(dir,n));}
try{
    const probe=path.join(temp,"UnpackProbe.java");
    fs.writeFileSync(probe,javaSource);
    const jvm=["-Xmx320m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8"];
    for(const thumb of [false,true])for(const swap of [false,true])for(const [idx,c] of cases.entries()){
        const d=fs.mkdtempSync(path.join(temp,"case-")), cart=path.join(d,"synth.gba"),
            out=path.join(d,"generated"), classes=path.join(d,"classes");
        fs.mkdirSync(classes);
        const f=fixture(thumb,swap,c);
        fs.writeFileSync(cart,f.rom);
        const words=expected(c);
        const hex=n=>(n>>>0).toString(16).padStart(8,"0");
        const answer=[GUARD,GUARD,GUARD,f.src+c.bytes.length,f.dst+words.length*4,MARK,
            words[0]??GUARD,words[1]??GUARD,GUARD,0].map(hex).join(" ");
        if(oracle)assert.equal(run("python3",["java/tests/holdout/snapshot_mgba.py",oracle,cart]),answer,
            `mGBA mode=${thumb} bank=${swap} case=${idx}`);
        run(process.execPath,["tools/recompiler.js",cart,"160","--profile","tools/profile-empty.json",
            "--java-dir",out,"--no-cartridge"]);
        fs.unlinkSync(cart);
        run(java,[...jvm,"-d",classes,...sources(out),...sources(path.join(root,"java/src/com/gba2apk/game")),probe]);
        const actual=run(java,["-Xmx120m","-cp",classes,"com.gba2apk.game.UnpackProbe",...[f.dst,f.src,f.dst,f.info].map(hex)]);
        if(c.reject)assert.match(actual,c.reject==="tamaño"?/^tamaño BitUnPack BIOS fuera de rango PC=/:/^valor BitUnPack BIOS fuera de ancho PC=/);
        else assert.equal(actual,answer,`detached JVM mode=${thumb} bank=${swap} case=${idx}`);
    }
    console.log(`BitUnPack SWI10: 48 exact detached ARM/Thumb cross-bank cases (32 partial), 4 atomic refusals${oracle?", plus 52 mGBA HLE comparisons":""}`);
}finally{fs.rmSync(temp,{recursive:true,force:true});}
