"use strict";
// Stock mGBA and exact cardinal model agree only for the sampled rotations;
// non-cardinal HLE float vs BIOS table rounding is not claimed.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const repo=path.resolve(__dirname,"../.."),d=fs.mkdtempSync(path.join(os.tmpdir(),"gba-obj-affine-stride-"));
const ref=process.argv[2]&&path.resolve(process.argv[2]);
assert(ref,"pass compiled obj-affine-stride-mgba-oracle.c");
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
const run=(f,a)=>execFileSync(f,a,{cwd:repo,encoding:"utf8",timeout:90000}).trim();
const names=p=>fs.readdirSync(p).filter(n=>n.endsWith(".java")).map(n=>path.join(p,n));
const hex=n=>(n>>>0).toString(16).padStart(8,"0"), half=n=>(n&65535).toString(16).padStart(4,"0");
function compare(got,expected,label){
    assert.equal(got.length,expected.length,label+" result count");
    for(let n=0;n<got.length;n++)assert.equal(got[n],expected[n],label+" row "+n);
}
const signed=n=>(n<<16)>>16;
const affine=(word,quadrant)=>{
    const x=signed(word),y=signed(word>>>16);
    return [[x,0,0,y],[0,-x,y,0],[-x,0,0,-y],[0,x,-y,0]][quadrant&3];
};
try{
    const b=Buffer.alloc(0x900),base=0x08000000,end=base+0xc0,seeds=[],rows=[],expected=[];
    b.writeUInt32LE(0xea00002e,0);b[0xb2]=0x96;b.writeUInt32LE(0xeafffffe,0xc0);
    b.write("OBJ AFFINE  ",0xa0);b.write("TSTA",0xac);
    let rejected=0;
    for(const [swap,thumb] of [[false,false],[false,true],[true,false],[true,true]]){
        const off=(swap?0x530:0x240)+(thumb?0x1e:0),key=base+off+Number(thumb);
        seeds.push(key);if(thumb){b.writeUInt16LE(0xdf0f,off);b.writeUInt16LE(0x4770,off+2);}
        else{b.writeUInt32LE(0xef0f0088,off);b.writeUInt32LE(0xe12fff1e,off+4);}
        const src=swap?0x03000200:0x02021260,dst=swap?0x020311c0:0x03002b00;
        const a=swap?0x80007fff:0x1999e002,c=swap?0x3333e951:0x80000000;
        for(const stride of [2,8,-4,0,3,-3])for(const t of [0,64,128,192])for(const count of [0,1,2]){
            rows.push([key,src,dst,count,stride,a,c,t,1].map(hex).join(" "));
            const out=Array.from({length:48},(_,i)=>0xa830+i);
            for(let i=0;i<count;i++)for(const [j,v] of affine(i?c:a,(t>>>6)+i).entries()){
                const n=(16+(((i*4+j)*stride)&~1)/2);
                assert.ok(n>=0&&n<out.length,"sentinels cover every store");
                out[n]=v;
            }
            expected.push([src,dst,count,stride,0x4767ba39,end|Number(thumb),0x900000df|(thumb?32:0),a,0x9abd006f|(t<<8),
                c,0xe7d90089|(((t+64)&255)<<8)].map(hex).concat(out.map(half)).join(" "));
        }
        for(const count of [-1,65537]){rows.push([key,src,dst,count,8,a,c,64,0].map(hex).join(" "));rejected++;}
    }
    const rom=path.join(d,"fixture.gba"),vectors=path.join(d,"vectors"),profile=path.join(d,"profile.json"),
        gen=path.join(d,"java"),classes=path.join(d,"classes"),probe=path.join(d,"ObjAffineStride.java");
    fs.writeFileSync(rom,b);fs.writeFileSync(vectors,rows.join("\n")+"\n");fs.writeFileSync(profile,JSON.stringify({seeds,relocations:[]}));
    compare(run(ref,[rom,vectors]).split("\n"),expected,"stock mGBA and exact stride model");
    run(process.execPath,["tools/recompiler.js",rom,"100","--java-dir",gen,"--profile",profile,"--no-cartridge","--audit",path.join(d,"audit.json")]);
    fs.unlinkSync(rom);
    fs.writeFileSync(probe,`
package com.gba2apk.game;
import java.nio.file.*;
import java.util.Arrays;
final class ObjAffineStride {
    static int h(String s){return Integer.parseUnsignedInt(s,16);}
    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int refused=0;
        for(String line:Files.readAllLines(Paths.get(args[0]))){
            String[] s=line.split(" ");int key=h(s[0]),src=h(s[1]),dst=h(s[2]),count=h(s[3]),stride=h(s[4]),
                a=h(s[5]),b=h(s[6]),t=h(s[7]);boolean ok=h(s[8])!=0;
            int p=0x9abd006f|t<<8,q=0xe7d90089|((t+64)&255)<<8,end=0x080000c0;
            Game g=new Game(new byte[0]);g.CPSR=0x900000df|((key&1)<<5);g.R[15]=key&~1;g.R[14]=end|(key&1);
            int[] before={src,dst,count,stride,0x4767ba39};
            System.arraycopy(before,0,g.R,0,before.length);
            g.ww(src,a);g.ww(src+4,p);g.ww(src+8,b);g.ww(src+12,q);
            for(int i=0;i<48;i++)g.wh(dst-32+2*i,0xa830+i);
            try{
                for(int i=0;i<4&&g.R[15]!=end;i++)
                    if(Program.run(g,(g.R[15]&~1)|(g.CPSR>>>5&1))<=0)throw new AssertionError("unemitted");
            }catch(IllegalStateException e){
                if(ok||!e.getMessage().contains("cantidad afín BIOS fuera de rango")
                     ||g.CPSR!=(0x900000df|((key&1)<<5))||!Arrays.equals(before,Arrays.copyOf(g.R,before.length)))throw e;
                for(int i=0;i<48;i++)if(g.rh(dst-32+2*i)!=0xa830+i)throw new AssertionError("partial write");
                refused++;continue;
            }
            if(!ok||g.R[15]!=end)throw new AssertionError("unexpected return");
            for(int i=0;i<5;i++)System.out.printf("%08x ",g.R[i]);
            System.out.printf("%08x %08x %08x %08x %08x %08x ",g.R[14],g.CPSR,g.rw(src),g.rw(src+4),g.rw(src+8),g.rw(src+12));
            for(int i=0;i<48;i++)System.out.printf("%s%04x",i==0?"":" ",g.rh(dst-32+2*i));
            System.out.println();
        }
        System.out.println("refused "+refused);
    }
}`);
    run(java,["-XX:-UsePerfData","-Xmx256m","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
        "-d",classes,...names(gen),...names(path.join(repo,"java/src/com/gba2apk/game")),probe]);
    const got=run(java,["-XX:-UsePerfData","-Xmx96m","-cp",classes,"com.gba2apk.game.ObjAffineStride",vectors]).split("\n");
    assert.equal(got.pop(),"refused "+rejected);compare(got,expected,"Java and exact stride model");
    console.log("PASS "+expected.length+" ObjAffineSet cardinal/stride cases; "+rejected+" atomic count refusals");
}finally{fs.rmSync(d,{recursive:true,force:true});}
