"use strict";
// Exhaustive admitted key/fine domain against pinned stock mGBA 0.10.5 (Linux exp2f profile).
// C witness: midi-octave-mgba-oracle.c. No BIOS firmware or hardware claim.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const repo=path.resolve(__dirname,"../.."),d=fs.mkdtempSync(path.join(os.tmpdir(),"gba-bios-midi-fine-"));
const ref=process.argv[2]&&path.resolve(process.argv[2]);
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
assert(ref,"pass compiled midi-octave-mgba-oracle.c");
const run=(f,a)=>execFileSync(f,a,{cwd:repo,encoding:"utf8",timeout:120000,maxBuffer:8<<20}).trim();
const names=p=>fs.readdirSync(p).filter(n=>n.endsWith(".java")).map(n=>path.join(p,n));
const hex=n=>(n>>>0).toString(16).padStart(8,"0");
try{
    const b=Buffer.alloc(0x780),base=0x08000000,end=base+0xc0,seeds=[],rows=[];
    b.writeUInt32LE(0xea00002e,0);b[0xb2]=0x96;b.writeUInt32LE(0xeafffffe,0xc0);
    let rejected=0;
    for(const [layout,thumb] of [[0,false],[0,true],[1,false],[1,true]]){
        const off=(layout?0x524:0x240)+(thumb?0x16:0),key=base+off+Number(thumb);
        seeds.push(key);
        if(thumb){b.writeUInt16LE(0xdf1f,off);b.writeUInt16LE(0x4770,off+2);}
        else{b.writeUInt32LE(0xef1f0000,off);b.writeUInt32LE(0xe12fff1e,off+4);}
        const psr=(layout?0x600000df:0x900000df)|(thumb?32:0);
        function row(addr,note,fine,w,ok){
            rows.push([key,psr,addr,note,fine,w,end,Number(ok)].map(hex).join(" "));
            if(!ok)rejected++;
        }
        const ram=layout?0x03007df8:0x0203fff8, group=(layout<<1)|Number(thumb);
        for(let note=0;note<128;note++)for(let fine=0;fine<256;fine++){
            if(((note+fine)&3)===group)row(ram,note,fine,0xffffffbf,true);
        }
        for(const w of [0,31,65537,0x80000001,0xffffffff])row(ram,118,248,w,true);
        row(ram,118,248,2340464,true); // Sensitive to the pinned exp2f's one-ULP boundary.
        for(const [addr,note,fine] of [[ram+1,60,0],[ram+4,60,0],[0x02040000,60,0],[0x03008000,60,0],
            [0x08000600,60,0],[0x04000000,60,0],[ram,-1,0],[ram,128,0],[ram,60,-1],[ram,60,256]])
            row(addr,note,fine,2340464,false);
    }
    const rom=path.join(d,"fixture.gba"),vectors=path.join(d,"vectors"),profile=path.join(d,"profile.json"),
        gen=path.join(d,"java"),classes=path.join(d,"classes"),probe=path.join(d,"BiosMidiFine.java");
    fs.writeFileSync(rom,b);fs.writeFileSync(vectors,rows.join("\n")+"\n");fs.writeFileSync(profile,JSON.stringify({seeds,relocations:[]}));
    const expected=run(ref,[rom,vectors]).split("\n");
    assert.equal(expected.length,rows.length-rejected);
    const rounding=expected.filter(s=>s.endsWith(" "+hex(2340464)));
    assert.ok(rounding.length===4,"rounding witness missing");
    run(process.execPath,["tools/recompiler.js",rom,"100","--java-dir",gen,"--profile",profile,"--no-cartridge","--audit",path.join(d,"audit.json")]);
    fs.unlinkSync(rom);
    fs.writeFileSync(probe,`
package com.gba2apk.game;
import java.nio.file.*;
import java.util.Arrays;
final class BiosMidiFine {
    static int h(String s){return Integer.parseUnsignedInt(s,16);}
    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int refused=0;
        Game g=new Game(new byte[0]);
        for(String line:Files.readAllLines(Paths.get(args[0]))){
            String[] s=line.split(" ");int key=h(s[0]),psr=h(s[1]),p=h(s[2]),note=h(s[3]),fine=h(s[4]),
                word=h(s[5]),end=h(s[6]);boolean ok=h(s[7])!=0;
            g.CPSR=psr;g.R[15]=key&~1;
            g.R[14]=end|(key&1);
            int[] args0={p,note,fine,0x76598734,0x342198ab};
            System.arraycopy(args0,0,g.R,0,args0.length);
            if(ok){g.ww(p,0x62cb304a);g.ww(p+4,word);}
            final int[] state={0};g.wordObserver=(reading,a,value)->{if(reading)state[0]++;};
            try{
                for(int i=0;i<4&&g.R[15]!=end;i++)
                    if(Program.run(g,(g.R[15]&~1)|(g.CPSR>>>5&1))<=0)throw new AssertionError("unemitted");
            }catch(IllegalStateException e){
                if(ok||!e.getMessage().contains("MidiKey2Freq")
                    ||!Arrays.equals(args0,Arrays.copyOf(g.R,args0.length))||g.CPSR!=psr||state[0]!=0)throw e;
                refused++;continue;
            }
            if(!ok||state[0]!=1||g.R[15]!=end)throw new AssertionError("write/read/refusal route");
            System.out.printf("%08x %08x %08x %08x %08x %08x %08x %08x %08x%n",
                g.R[0],g.R[1],g.R[2],g.R[3],g.R[4],g.R[14],g.CPSR,g.rw(p),g.rw(p+4));
        }
        System.out.println("refused "+refused);
    }
}`);
    run(java,["-XX:-UsePerfData","-Xmx256m","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
        "-d",classes,...names(gen),...names(path.join(repo,"java/src/com/gba2apk/game")),probe]);
    const got=run(java,["-XX:-UsePerfData","-Xmx96m","-cp",classes,"com.gba2apk.game.BiosMidiFine",vectors]).split("\n");
    assert.equal(got.pop(),"refused "+rejected);
    assert.equal(got.length,expected.length);
    for(let i=0;i<expected.length;i++)assert.equal(got[i],expected[i],"mGBA row "+i);
    console.log("PASS "+expected.length+" ARM/Thumb mGBA pitch cases including all 32768 note/fine pairs, and "+rejected+" refusal controls");
}finally{fs.rmSync(d,{recursive:true,force:true});}
