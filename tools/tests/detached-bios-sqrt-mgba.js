"use strict";
// Authored SWI 08 lanes: emitted Java vs the existing generic mGBA SWI runner
// (bios-checksum-mgba-oracle.c). Not a physical BIOS or cycle oracle.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
assert(oracle,"pass compiled bios-checksum-mgba-oracle.c");
const repo=path.resolve(__dirname,"../.."),d=fs.mkdtempSync(path.join(os.tmpdir(),"gba-sqrt-native-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
const run=(file,args)=>execFileSync(file,args,{cwd:repo,encoding:"utf8",timeout:90000}).trim();
const names=dir=>fs.readdirSync(dir).filter(n=>n.endsWith(".java")).map(n=>path.join(dir,n));
const hex=x=>(x>>>0).toString(16).padStart(8,"0");
const rows=[],expected=[],seeds=[];
const sources=[0,1,2,3,4,15,16,17,0x7fffffff,0x80000000,0x80000001,0xffffffff];
for(const k of [255,256,46340,46341,65535])for(const j of [-1,0,1])sources.push(k*k+j);
const root=n=>{
    let lo=0n,hi=65536n;
    while(hi-lo>1n){const mid=(lo+hi)>>1n;if(mid*mid<=BigInt(n))lo=mid;else hi=mid;}
    return Number(lo);
};
try {
    const b=Buffer.alloc(0x780,0xff),base=0x08000000,end=base+0xc0;
    b.writeUInt32LE(0xea00002e,0);b[0xb2]=0x96;b.writeUInt32LE(0xeafffffe,0xc0);
    let skipped=0;
    for(const at of [0x214,0x640])for(const kind of ["arm","thumb","eq"]){
        const off=at+({arm:0,thumb:0x12,eq:0x30}[kind]),thumb=kind==="thumb",key=base+off+Number(thumb);
        seeds.push(key);
        if(thumb){b.writeUInt16LE(0xdf08,off);b.writeUInt16LE(0x4770,off+2);}
        else {b.writeUInt32LE(kind==="eq"?0x0f0800b5:0xef080042,off);b.writeUInt32LE(0xe12fff1e,off+4);}
        for(const v of sources)for(const flags of [0x90000000,0x60000000]){
            const psr=(flags|0xdf|(thumb?32:0))>>>0,taken=kind!=="eq"||(flags&0x40000000)!==0;
            if(!taken)skipped++;
            rows.push([key,psr,v,end].map(hex).join(" "));
            expected.push([taken?root(v):v,v^0x818b3c7f,v^0x8c79aa87,v^0x9f86b211,v^0x77743743,end|Number(thumb),psr].map(hex).join(" "));
        }
    }
    const rom=path.join(d,"fixture.gba"),vectors=path.join(d,"vectors"),profile=path.join(d,"profile.json"),
        gen=path.join(d,"generated"),classes=path.join(d,"classes"),probe=path.join(d,"BiosSqrtNative.java");
    fs.writeFileSync(rom,b);fs.writeFileSync(vectors,rows.join("\n")+"\n");
    fs.writeFileSync(profile,JSON.stringify({seeds,relocations:[]}));
    assert.deepEqual(run(oracle,[rom,vectors,"stall"]).split("\n"),expected,"stock HLE vs integer sqrt");
    run(process.execPath,["tools/recompiler.js",rom,"100","--profile",profile,"--java-dir",gen,"--no-cartridge","--audit",path.join(d,"audit.json")]);
    fs.unlinkSync(rom);
    fs.writeFileSync(probe,`
package com.gba2apk.game;
import java.nio.file.*;
final class BiosSqrtNative {
    static int hex(String s){return Integer.parseUnsignedInt(s,16);}
    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge present");
        Game g=new Game(new byte[0]);
        for(String line:Files.readAllLines(Paths.get(args[0]))){
            String[] s=line.split(" ");
            int key=hex(s[0]),psr=hex(s[1]),v=hex(s[2]),end=hex(s[3]);
            int[] before={v,v^0x818b3c7f,v^0x8c79aa87,v^0x9f86b211,v^0x77743743};
            System.arraycopy(before,0,g.R,0,before.length);
            g.CPSR=psr;g.R[15]=key&~1;g.R[14]=end|(key&1);
            g.ww(0x02000600,0x089abcde);
            for(int i=0;i<4&&g.R[15]!=end;i++)
                if(Program.run(g,(g.R[15]&~1)|(g.CPSR>>>5&1))<=0)throw new AssertionError("unemitted");
            if(g.R[15]!=end||g.rw(0x02000600)!=0x089abcde)throw new AssertionError("return/sentinel");
            System.out.printf("%08x %08x %08x %08x %08x %08x %08x%n",
                g.R[0],g.R[1],g.R[2],g.R[3],g.R[4],g.R[14],g.CPSR);
        }
    }
}`);
    run(java,["-XX:-UsePerfData","-Xmx256m","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
        "-d",classes,...names(gen),...names(path.join(repo,"java/src/com/gba2apk/game")),probe]);
    assert.deepEqual(run(java,["-XX:-UsePerfData","-Xmx96m","-cp",classes,"com.gba2apk.game.BiosSqrtNative",vectors]).split("\n"),
        expected,"detached Java vs integer sqrt and stock HLE");
    console.log("PASS "+(rows.length-skipped)+" taken BIOS sqrt and "+skipped+" untaken ARM conditions matched stock mGBA and integer oracle");
}finally{fs.rmSync(d,{recursive:true,force:true});}
