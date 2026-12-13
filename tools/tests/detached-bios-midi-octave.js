"use strict";
// mGBA 0.10.5 HLE and an independent floating-input/power-of-two model.
// C witness: midi-octave-mgba-oracle.c. No BIOS firmware or hardware claim.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const repo=path.resolve(__dirname,"../.."),d=fs.mkdtempSync(path.join(os.tmpdir(),"gba-bios-midi-octave-"));
const ref=process.argv[2]&&path.resolve(process.argv[2]);
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
assert(ref,"pass compiled midi-octave-mgba-oracle.c");
const run=(f,a)=>execFileSync(f,a,{cwd:repo,encoding:"utf8",timeout:90000}).trim();
const names=p=>fs.readdirSync(p).filter(n=>n.endsWith(".java")).map(n=>path.join(p,n));
const hex=n=>(n>>>0).toString(16).padStart(8,"0");
try{
    const b=Buffer.alloc(0x780),base=0x08000000,end=base+0xc0,seeds=[],rows=[],expected=[];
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
            if(!ok){rejected++;return;}
            const freq=Math.trunc(Math.fround(w)/2**((180-note)/12));
            expected.push([freq,note,fine,0x76598734,0x342198ab,end|Number(thumb),psr,0x62cb304a,w].map(hex).join(" "));
        }
        const ram=layout?0x03007df8:0x0203fff8;
        for(let note=0;note<=120;note+=12)for(const w of [0,31,32767,65537,0x7fffffff,0x80000001,0xffffffbf,0xffffffff])
            row(ram,note,0,w,true);
        for(const [addr,note,fine] of [[ram+1,60,0],[ram+4,60,0],[0x02040000,60,0],[0x03008000,60,0],
            [0x08000600,60,0],[0x04000000,60,0],[ram,118,248],[ram,61,0],[ram,120,1],
            [ram,-1,0],[ram,128,0],[ram,60,256]])row(addr,note,fine,2340464,false);
    }
    const rom=path.join(d,"fixture.gba"),vectors=path.join(d,"vectors"),profile=path.join(d,"profile.json"),
        gen=path.join(d,"java"),classes=path.join(d,"classes"),probe=path.join(d,"BiosMidiOctave.java");
    fs.writeFileSync(rom,b);fs.writeFileSync(vectors,rows.join("\n")+"\n");fs.writeFileSync(profile,JSON.stringify({seeds,relocations:[]}));
    assert.deepEqual(run(ref,[rom,vectors]).split("\n"),expected,"mGBA results vs exact octave");
    run(process.execPath,["tools/recompiler.js",rom,"100","--java-dir",gen,"--profile",profile,"--no-cartridge","--audit",path.join(d,"audit.json")]);
    fs.unlinkSync(rom);
    fs.writeFileSync(probe,`
package com.gba2apk.game;
import java.nio.file.*;
import java.util.Arrays;
final class BiosMidiOctave {
    static int h(String s){return Integer.parseUnsignedInt(s,16);}
    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int refused=0;
        for(String line:Files.readAllLines(Paths.get(args[0]))){
            String[] s=line.split(" ");int key=h(s[0]),psr=h(s[1]),p=h(s[2]),note=h(s[3]),fine=h(s[4]),
                word=h(s[5]),end=h(s[6]);boolean ok=h(s[7])!=0;
            Game g=new Game(new byte[0]);g.CPSR=psr;g.R[15]=key&~1;
            g.R[14]=end|(key&1);
            int[] args0={p,note,fine,0x76598734,0x342198ab};
            System.arraycopy(args0,0,g.R,0,args0.length);
            if(ok){g.ww(p,0x62cb304a);g.ww(p+4,word);}
            final int[] state={0};g.wordObserver=(reading,a,value)->{if(reading)state[0]++;};
            try{
                for(int i=0;i<4&&g.R[15]!=end;i++)
                    if(Program.run(g,(g.R[15]&~1)|(g.CPSR>>>5&1))<=0)throw new AssertionError("unemitted");
            }catch(IllegalStateException e){
                if((ok&&args.length==1)||!e.getMessage().contains(args.length==1?"MidiKey2Freq":"BIOS SWI 1f en")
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
    const baseline=!!process.env.BIOS_MIDI_OCTAVE_BASELINE;
    const got=run(java,["-XX:-UsePerfData","-Xmx96m","-cp",classes,"com.gba2apk.game.BiosMidiOctave",vectors,...(baseline?["base"]:[])]).split("\n");
    assert.equal(got.pop(),"refused "+(baseline?rows.length:rejected));
    assert.deepEqual(got,baseline?[]:expected);
    console.log(baseline?"BASELINE all "+expected.length+" exact octave calls rejected":
        "PASS "+expected.length+" exact octave ARM/Thumb mGBA cases and "+rejected+" refusal controls");
}finally{fs.rmSync(d,{recursive:true,force:true});}
