"use strict";
// Optional oracle built from thumb-subword-wrap-mgba-oracle.c against stock mGBA.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"thumb-subword-wrap-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),B=0x08000000,u=n=>n>>>0;
const modes=[
    [0x5e41,"LDRSH",1,null], // r1,[r0,r1]: destination aliases index.
    [0x5640,"LDRSB",0,null], // r0,[r0,r1]: destination aliases base.
    [0x5a42,"LDRH",2,null],
    [0x8843,"LDRH",3,2],
    [0x5240,"STRH",0,null], // data aliases base.
    [0x8042,"STRH",2,2]
];
const init=[0xf81e527a,0x93817f26,0x6f80fd64,0x0652eeaa];
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,encoding:"utf8",stdio:["ignore","pipe","pipe"],maxBuffer:8*1024*1024});
const hex=n=>u(n).toString(16).padStart(8,"0");
function model([,m,d,imm],base,size,r0,r1){
    const r=[r0,r1,0xa6c25a9d,0x1357bc9c],bytes=new Map(),p=[size-8,size-4,0,4];
    for(let i=0;i<4;i++)for(let lane=0;lane<4;lane++)bytes.set(p[i]+lane,(init[i]>>>(8*lane))&255);
    const a=(r0-base+(imm??r1))&(size-1),align=a&~1,
        lane=bytes.get(a),half=bytes.get(align)|(bytes.get(align+1)<<8);
    assert(bytes.has(a)&&bytes.has(align)&&bytes.has(align+1));
    if(m==="LDRSH")r[d]=a&1?(lane<<24)>>24:(half<<16)>>16;
    else if(m==="LDRSB")r[d]=(lane<<24)>>24;
    else if(m==="LDRH")r[d]=a&1?(half>>>8)|(half<<24):half;
    else{bytes.set(align,r[d]&255);bytes.set(align+1,(r[d]>>>8)&255);}
    const after=p.map(at=>[0,1,2,3].reduce((v,j)=>v|(bytes.get(at+j)<<(j*8)),0));
    return [...r,0xa00000ff,...after].map(hex).join(" ");
}
try{
    const cart=path.join(tmp,"fixture.gba"),profile=path.join(tmp,"profile.json"),gen=path.join(tmp,"java"),
        audit=path.join(tmp,"audit.json"),classes=path.join(tmp,"classes"),vectors=path.join(tmp,"vectors.txt"),
        check=path.join(tmp,"ThumbSubwordWrapProbe.java");
    const rom=Buffer.alloc(0x900,0xff),seeds=[],input=[],expected=[];
    rom[0xb2]=0x96;rom.writeUInt32LE(0xea00002e,0);rom.writeUInt32LE(0xeafffffe,0xc0);
    let crossings=0;
    for(const layout of [0x242,0x624])for(const [i,op] of modes.entries()){
        const site=layout+8*i,key=B+site+1;
        rom.writeUInt16LE(op[0],site);rom.writeUInt16LE(0xe7fe,site+2);
        seeds.push("0x"+key.toString(16));
        for(const [base,size] of [[0x02000000,0x40000],[0x03000000,0x8000]])for(const mirror of [1,3])
        for(const displacement of [-4,-3,-2,-1,0,1])for(const offset of [1,2]){
            if(op[3]!==null&&offset===1)continue;
            const r0=base+mirror*size+displacement;
            input.push([key,base,base+size-4,r0,offset].map(hex).join(" "));
            expected.push(model(op,base,size,r0,offset));
            if(displacement<0&&displacement+(op[3]??offset)>=0)crossings++;
        }
    }
    assert.equal(crossings,128);
    fs.writeFileSync(cart,rom);fs.writeFileSync(profile,JSON.stringify({seeds,relocations:[]}));
    fs.writeFileSync(vectors,input.join("\n")+"\n");
    run(process.execPath,["tools/recompiler.js",cart,"128","--profile",profile,"--java-dir",gen,"--no-cartridge","--audit",audit]);
    const native=oracle?run(oracle,[cart,vectors]).trim().split("\n"):null;
    fs.unlinkSync(cart);fs.mkdirSync(classes);
    fs.writeFileSync(check,`
package com.gba2apk.game;
import java.nio.file.*;
final class ThumbSubwordWrapProbe {
    public static void main(String[] args)throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        Game g=new Game(new byte[0]);
        for(String line:Files.readAllLines(Paths.get(args[0]))){
            String[] w=line.split(" ");int[] v=new int[5];
            for(int i=0;i<5;i++)v[i]=Integer.parseUnsignedInt(w[i],16);
            int[] p={v[2]-4,v[2],v[1],v[1]+4},init={0xf81e527a,0x93817f26,0x6f80fd64,0x0652eeaa};
            for(int i=0;i<4;i++)g.ww(p[i],init[i]);
            g.R[0]=v[3];g.R[1]=v[4];g.R[2]=0xa6c25a9d;g.R[3]=0x1357bc9c;g.CPSR=0xa00000ff;
            if(Program.run(g,v[0])<=0)throw new AssertionError("missing code");
            System.out.printf("%08x %08x %08x %08x %08x",g.R[0],g.R[1],g.R[2],g.R[3],g.CPSR);
            for(int a:p)System.out.printf(" %08x",g.rw(a));
            System.out.println();
        }
    }
}`);
    const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java",
        src=d=>fs.readdirSync(d).filter(x=>x.endsWith(".java")).map(n=>path.join(d,n));
    run(java,["-Xmx260m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),check]);
    const result=run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.ThumbSubwordWrapProbe",vectors]).trim().split("\n");
    assert.equal(result.length,input.length);if(native)assert.equal(native.length,input.length);
    for(let i=0;i<input.length;i++){
        assert.equal(result[i],expected[i],"Java "+input[i]);
        if(native)assert.equal(native[i],expected[i],"mGBA "+input[i]);
    }
    console.log("Thumb WRAM boundaries: "+input.length+" Java matches"+(oracle?" and stock mGBA matches":"")+
        " with independent bytes, "+crossings+" actual crossings, two relocations, flags and four guarded words");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
