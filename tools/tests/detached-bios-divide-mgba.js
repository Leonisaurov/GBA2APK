"use strict";
// SWI 06/07, whose input register order differs. Test the HLE arithmetic
// result against signed BigInt and stock mGBA, not physical BIOS delay.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
assert(oracle,"pass compiled bios-checksum-mgba-oracle.c");
const repo=path.resolve(__dirname,"../.."),d=fs.mkdtempSync(path.join(os.tmpdir(),"gba-divide-native-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
const run=(file,args)=>execFileSync(file,args,{cwd:repo,encoding:"utf8",timeout:90000}).trim();
const names=dir=>fs.readdirSync(dir).filter(n=>n.endsWith(".java")).map(n=>path.join(dir,n));
const hex=x=>(x>>>0).toString(16).padStart(8,"0");
const line=xs=>xs.map(hex).join(" ");
const samples=[
  [-0x80000000,-1],[-0x80000000,1],[-0x80000000,2],[-0x80000000,-0x80000000],
  [0x7fffffff,-0x80000000],[0x7fffffff,1],[0x7fffffff,-1],[0x7fffffff,65535],
  [-0x80000000,65535],[0,-1],[0,-0x80000000],[0,0],[1,0],[-1,0],
  [1234567,37],[-1234567,37],[1234567,-37],[-1234567,-37],
  [1023,1024],[-1023,1024],[1024,1024],[1025,1024]
];
const rows=[],expected=[],seeds=[];
try {
    const b=Buffer.alloc(0x1000,0xff),base=0x08000000,end=base+0xc0;
    b.writeUInt32LE(0xea00002e,0);b[0xb2]=0x96;b.writeUInt32LE(0xeafffffe,0xc0);
    let skipped=0,rejected=0;
    for(const at of [0x214,0x640])for(const no of [6,7])for(const kind of ["arm","thumb","eq"]){
        const off=at+(no-6)*0x80+({arm:0,thumb:0x12,eq:0x30}[kind]),thumb=kind==="thumb",key=base+off+Number(thumb);
        seeds.push(key);
        if(thumb){b.writeUInt16LE(0xdf00|no,off);b.writeUInt16LE(0x4770,off+2);}
        else {b.writeUInt32LE(((kind==="eq"?0x0f0000b5:0xef000042)|(no<<16))>>>0,off);b.writeUInt32LE(0xe12fff1e,off+4);}
        const cases=samples.concat([[2,0],[-2,0],[0x7fffffff,0],[-0x80000000,0]]);
        for(const [numerator,denominator] of cases)for(const flags of [0x90000000,0x60000000]){
            const psr=(flags|0xdf|(thumb?32:0))>>>0,taken=kind!=="eq"||(flags&0x40000000)!==0;
            const [r0,r1]=no===6?[numerator,denominator]:[denominator,numerator];
            const pre=[r0,r1,r0^0x8c79aa87,r0^0x9f86b211,r0^0x77743743,end|Number(thumb),psr];
            if(taken&&denominator===0&&Math.abs(numerator)>1){
                rows.push(line([key,psr,r0,0,r1]));rejected++;continue;
            }
            rows.push(line([key,psr,r0,end,r1]));
            if(taken){
                const a=BigInt(numerator),b=BigInt(denominator);
                const q=b===0n?(a<0n?-1n:1n):a/b;
                pre[0]=Number(q);pre[1]=Number(b===0n?a:a%b);pre[3]=Number(q<0n?-q:q);
            }else skipped++;
            expected.push(line(pre));
        }
    }
    const rom=path.join(d,"fixture.gba"),vectors=path.join(d,"vectors"),profile=path.join(d,"profile.json"),
        gen=path.join(d,"generated"),classes=path.join(d,"classes"),probe=path.join(d,"BiosDivideNative.java");
    fs.writeFileSync(rom,b);fs.writeFileSync(vectors,rows.join("\n")+"\n");
    fs.writeFileSync(profile,JSON.stringify({seeds,relocations:[]}));
    assert.deepEqual(run(oracle,[rom,vectors,"pair"]).split("\n"),expected,"stock HLE vs signed division");
    run(process.execPath,["tools/recompiler.js",rom,"100","--profile",profile,"--java-dir",gen,"--no-cartridge","--audit",path.join(d,"audit.json")]);
    fs.unlinkSync(rom);
    fs.writeFileSync(probe,`
package com.gba2apk.game;
import java.nio.file.*;
final class BiosDivideNative {
    static int hex(String s){return Integer.parseUnsignedInt(s,16);}
    public static void main(String[] args)throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge present");
        Game g=new Game(new byte[0]);int rejected=0;
        for(String line:Files.readAllLines(Paths.get(args[0]))){
            String[] s=line.split(" ");
            int key=hex(s[0]),psr=hex(s[1]),r0=hex(s[2]),target=hex(s[3]),r1=hex(s[4]),end=0x080000c0;
            int[] before={r0,r1,r0^0x8c79aa87,r0^0x9f86b211,r0^0x77743743};
            System.arraycopy(before,0,g.R,0,before.length);
            g.CPSR=psr;g.R[15]=key&~1;g.R[14]=end|(key&1);
            g.ww(0x02000600,0x089abcde);
            try {
                for(int i=0;i<4&&g.R[15]!=end;i++)
                    if(Program.run(g,(g.R[15]&~1)|(g.CPSR>>>5&1))<=0)throw new AssertionError("unemitted");
                if(target==0||g.R[15]!=target||g.rw(0x02000600)!=0x089abcde)
                    throw new AssertionError("return or sentinel");
            } catch(IllegalStateException unsupported) {
                if(target!=0||!unsupported.getMessage().contains("por cero")||g.CPSR!=psr||g.rw(0x02000600)!=0x089abcde)throw unsupported;
                for(int i=0;i<before.length;i++)if(g.R[i]!=before[i])throw new AssertionError("mutation before refusal");
                rejected++;
                continue;
            }
            System.out.printf("%08x %08x %08x %08x %08x %08x %08x%n",
                g.R[0],g.R[1],g.R[2],g.R[3],g.R[4],g.R[14],g.CPSR);
        }
        if(rejected!=${rejected})throw new AssertionError("missing zero-divisor refusal");
    }
}`);
    run(java,["-XX:-UsePerfData","-Xmx256m","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
        "-d",classes,...names(gen),...names(path.join(repo,"java/src/com/gba2apk/game")),probe]);
    assert.deepEqual(run(java,["-XX:-UsePerfData","-Xmx96m","-cp",classes,"com.gba2apk.game.BiosDivideNative",vectors]).split("\n"),
        expected,"detached Java vs signed divide and stock HLE");
    console.log("PASS "+(expected.length-skipped)+" DIV/DIVARM results, "+skipped+" predicated-off controls and "+rejected+" bounded zero-divisor refusals");
}finally{fs.rmSync(d,{recursive:true,force:true});}
