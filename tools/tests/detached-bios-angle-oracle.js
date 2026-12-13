"use strict";
// GBA BIOS-style raw turns versus mGBA HLE's explicit uint16_t narrowing.
// BIOS branch _0000058A adds 0x10000 and returns unmasked at _0000059E:
// https://github.com/camthesaxman/gba_bios/blob/master/asm/bios.s
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const repo=path.resolve(__dirname,"../.."),d=fs.mkdtempSync(path.join(os.tmpdir(),"gba-bios-angle-"));
const ref=process.argv[2]&&path.resolve(process.argv[2]);
assert(ref,"pass compiled bios-angle-mgba-oracle.c");
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
const run=(f,a)=>execFileSync(f,a,{cwd:repo,encoding:"utf8",timeout:100000}).trim();
const names=p=>fs.readdirSync(p).filter(n=>n.endsWith(".java")).map(n=>path.join(p,n));
const hex=n=>(n>>>0).toString(16).padStart(8,"0");
const points=[-32768,-32767,-16385,-16384,-16383,-2,-1,0,1,2,16383,16384,16385,32766,32767];
const coeff=[169n,912n,2332n,4022n,5802n,8321n,13905n,41721n];
const word=n=>BigInt.asIntN(32,n);
function tan(s){
    const a=-(word(s*s)>>14n);
    let p=0n;
    for(const f of coeff)p=f+(word(p*a)>>14n);
    return [Number(word(s*p)>>16n),Number(a),Number(p)];
}
function angle(x,y){
    if(!y)return [x<0?0x8000:0,y,368];
    if(!x)return [y<0?0xc000:0x4000,y,368];
    const ax=Math.abs(x),ay=Math.abs(y);
    const vertical=ay>ax||(ay===ax&&x<0&&y<0);
    const [n,d]=vertical?[x,y]:[y,x];
    const [rotation,a]=tan((BigInt(n)*0x4000n)/BigInt(d));
    const full=vertical?(y<0?0xc000:0x4000)-rotation:(x<0?0x8000:y<0?0x10000:0)+rotation;
    return [full,a,368];
}
function compare(got,expected,label){
    assert.equal(got.length,expected.length,label+" count");
    for(let i=0;i<got.length;i++)assert.equal(got[i],expected[i],label+" vector "+i);
}
try{
    const b=Buffer.alloc(0x900),base=0x08000000,end=base+0xc0,seeds=[],rows=[],expected=[],stock=[];
    b.writeUInt32LE(0xea00002e,0);b[0xb2]=0x96;b.writeUInt32LE(0xeafffffe,0xc0);
    b.write("BIOS ANGLE  ",0xa0);b.write("TSTA",0xac);
    let fullTurns=0;
    for(const [layout,thumb] of [[0,false],[0,true],[1,false],[1,true]])for(const service of [9,10]){
        const off=(layout?0x534:0x238)+(service===9?0:0x38)+(thumb?0x12:0),key=base+off+Number(thumb);
        seeds.push(key);
        if(thumb){b.writeUInt16LE(0xdf00|service,off);b.writeUInt16LE(0x4770,off+2);}
        else{b.writeUInt32LE((0xef000042|(service<<16))>>>0,off);b.writeUInt32LE(0xe12fff1e,off+4);}
        const psr=(layout?0x900000df:0x600000df)|(thumb?32:0);
        for(const x of points)for(const y of service===9?[0xe5819957]:points){
            rows.push([key,x,y,psr].map(hex).join(" "));
            const [angle0,r1,r3]=service===9?tan(BigInt(x)):angle(x,y);
            const tail=[r1,0x452377ab,r3,0xf123d6e8,end|Number(thumb),psr].map(hex).join(" ");
            expected.push(hex(angle0)+" "+tail);
            stock.push(hex(service===10?angle0&0xffff:angle0)+" "+tail);
            if(service===10&&angle0===0x10000)fullTurns++;
        }
    }
    assert.equal(fullTurns,12,"raw full-turn controls in every layout");
    const rom=path.join(d,"fixture.gba"),vectors=path.join(d,"vectors"),profile=path.join(d,"profile.json"),
        gen=path.join(d,"java"),classes=path.join(d,"classes"),probe=path.join(d,"BiosAngleNative.java");
    fs.writeFileSync(rom,b);fs.writeFileSync(vectors,rows.join("\n")+"\n");fs.writeFileSync(profile,JSON.stringify({seeds,relocations:[]}));
    compare(run(ref,[rom,vectors]).split("\n"),stock,"native HLE and angle model");
    run(process.execPath,["tools/recompiler.js",rom,"100","--java-dir",gen,"--profile",profile,"--no-cartridge","--audit",path.join(d,"audit.json")]);fs.unlinkSync(rom);
    fs.writeFileSync(probe,`
package com.gba2apk.game;
import java.nio.file.*;
final class BiosAngleNative {
    static int h(String s){return Integer.parseUnsignedInt(s,16);}
    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        Game g=new Game(new byte[0]);
        final int end=0x080000c0;
        for(String line:Files.readAllLines(Paths.get(args[0]))){
            String[] s=line.split(" ");int key=h(s[0]),x=h(s[1]),y=h(s[2]),psr=h(s[3]);
            g.CPSR=psr;g.R[15]=key&~1;g.R[14]=end|(key&1);
            g.R[0]=x;g.R[1]=y;g.R[2]=0x452377ab;g.R[3]=0x9753210f;g.R[4]=0xf123d6e8;
            for(int i=0;i<4&&g.R[15]!=end;i++)
                if(Program.run(g,(g.R[15]&~1)|(g.CPSR>>>5&1))<=0)throw new AssertionError("unemitted");
            if(g.R[15]!=end)throw new AssertionError("wrong return");
            System.out.printf("%08x %08x %08x %08x %08x %08x %08x%n",g.R[0],g.R[1],g.R[2],g.R[3],g.R[4],g.R[14],g.CPSR);
        }
    }
}`);
    run(java,["-XX:-UsePerfData","-Xmx256m","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
        "-d",classes,...names(gen),...names(path.join(repo,"java/src/com/gba2apk/game")),probe]);
    compare(run(java,["-XX:-UsePerfData","-Xmx96m","-cp",classes,"com.gba2apk.game.BiosAngleNative",vectors]).split("\n"),
        expected,"detached Java and raw angle model");
    console.log("PASS "+(rows.length-fullTurns)+" exact SWI 09/0A witnesses and "+fullTurns+
        " intentional full-turn R0 contrasts (0x10000 raw; 0x0000 HLE) across ARM/Thumb and two placements");
}finally{fs.rmSync(d,{recursive:true,force:true});}
