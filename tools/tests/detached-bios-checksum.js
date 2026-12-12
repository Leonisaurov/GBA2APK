"use strict";
// Java AOT and stock mGBA SWI 0x0D in both instruction sets, with guards.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-bios-checksum-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]);
assert(oracle,"pass compiled bios-checksum-mgba-oracle.c");
const run=(bin,args)=>execFileSync(bin,args,{encoding:"utf8",cwd:root,timeout:90000}).trim();
const src=d=>fs.readdirSync(d).filter(x=>x.endsWith(".java")).map(x=>path.join(d,x));
const hex=x=>(x>>>0).toString(16).padStart(8,"0");
try{
    const rom=Buffer.alloc(0xb00,255),base=0x08000000,end=base+0xc0,keys=[],rows=[],expected=[];
    rom[0xb2]=0x96;rom.writeUInt32LE(0xea00002e,0);rom.writeUInt32LE(0xeafffffe,0xc0);
    for(const layout of [0x244,0x650])for(const shape of ["ARM","THUMB","EQ","OTHER_ARM","OTHER_THUMB"]){
        const idx=["ARM","THUMB","EQ","OTHER_ARM","OTHER_THUMB"].indexOf(shape);
        const thumb=shape.includes("THUMB"),other=shape.includes("OTHER"),off=layout+idx*0x20+(thumb?2:0),key=base+off+Number(thumb);
        keys.push(key);
        if(thumb){rom.writeUInt16LE(other?0xdfee:0xdf0d,off);rom.writeUInt16LE(0x4770,off+2);}
        else{rom.writeUInt32LE(other?0xefee0000:shape==="EQ"?0x0f0d00b5:0xef0d0042,off);rom.writeUInt32LE(0xe12fff1e,off+4);}
        for(const flags of [0x80000000,0x60000000])for(const pattern of [0,0x921ce774,0xffffffff]){
            const psr=(flags|0xdf|(thumb?32:0))>>>0,taken=shape!=="EQ"||(flags&0x40000000)!==0;
            rows.push([key,psr,pattern,other?0:end].map(hex).join(" "));
            if(!other)expected.push([taken?0xbaae187f:pattern,taken?1:pattern^0x818b3c7f,pattern^0x8c79aa87,
                taken?0x4000:pattern^0x9f86b211,pattern^0x77743743,end|Number(thumb),psr].map(hex).join(" "));
        }
    }
    const cart=path.join(tmp,"fixture.gba"),vectors=path.join(tmp,"vectors"),profile=path.join(tmp,"profile.json"),
        gen=path.join(tmp,"java"),check=path.join(tmp,"BiosChecksum.java"),classes=path.join(tmp,"classes");
    fs.writeFileSync(cart,rom);fs.writeFileSync(vectors,rows.join("\n")+"\n");
    fs.writeFileSync(profile,JSON.stringify({seeds:keys,relocations:[]}));
    assert.deepEqual(run(oracle,[cart,vectors]).split("\n"),expected);
    run(process.execPath,["tools/recompiler.js",cart,"100","--profile",profile,"--java-dir",gen,
        "--no-cartridge","--audit",path.join(tmp,"audit.json")]);fs.unlinkSync(cart);
    fs.writeFileSync(check,`
package com.gba2apk.game;
import java.nio.file.*;
final class BiosChecksum {
    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int rejected=0;
        for(String line:Files.readAllLines(Paths.get(args[0]))){
            String[] s=line.split(" ");
            int key=Integer.parseUnsignedInt(s[0],16),psr=Integer.parseUnsignedInt(s[1],16),
                v=Integer.parseUnsignedInt(s[2],16),end=Integer.parseUnsignedInt(s[3],16);
            Game g=new Game(new byte[0]);g.CPSR=psr;g.R[15]=key&~1;
            int[] initial={v,v^0x818b3c7f,v^0x8c79aa87,v^0x9f86b211,v^0x77743743};
            System.arraycopy(initial,0,g.R,0,5);
            g.R[14]=0x080000c0|(key&1);g.ww(0x02000600,0x089abcde);
            String err="";
            try{
                for(int i=0;i<4&&g.R[15]!=end;i++){
                    if(Program.run(g,(g.R[15]&~1)|(g.CPSR>>>5&1))<=0)
                        throw new AssertionError("missing operation");
                }
            }catch(IllegalStateException e){err=e.getMessage();}
            if(g.rw(0x02000600)!=0x089abcde||g.CPSR!=psr)throw new AssertionError("changed unrelated state");
            if(end==0 || (args.length>1&&!err.isEmpty())){
                if(!err.contains("BIOS SWI "+(end==0?"ee":"d")))throw new AssertionError("wrong SWI failure "+err);
                for(int i=0;i<5;i++)if(g.R[i]!=initial[i])throw new AssertionError("refused SWI clobber");
                rejected++;continue;
            }
            if(g.R[15]!=end)throw new AssertionError("wrong SWI return: "+err);
            System.out.printf("%08x %08x %08x %08x %08x %08x %08x%n",
                g.R[0],g.R[1],g.R[2],g.R[3],g.R[4],g.R[14],g.CPSR);
        }
        System.out.println("refused "+rejected);
    }
}`);
    const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
    run(java,["-Xmx260m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),check]);
    const baseline=!!process.env.BIOS_CHECKSUM_BASELINE;
    const got=run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.BiosChecksum",vectors,...(baseline?["base"]:[])]).split("\n");
    const skipped=rows.filter(l=>l.endsWith(hex(end))&&l.includes(" 800000df ")&&
        [0x284,0x690].includes(parseInt(l.slice(0,8),16)-base));
    assert.equal(skipped.length,6);
    assert.equal(got.pop(),baseline?"refused 54":"refused 24");
    assert.deepEqual(got,baseline?expected.filter((_,i)=>i%18>=12&&i%18<15):expected);
    console.log(baseline?"BASELINE 30 supported BIOS checksum calls rejected in Java; mGBA succeeded":
        "PASS 30 BIOS checksum calls, 6 untaken predicates, 24 unsupported controls (ARM/Thumb, two relocations)");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
