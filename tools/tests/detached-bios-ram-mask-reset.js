"use strict";
// Independent stock HLE and byte-mask model for SWI 01 bits 0..4.
// Reuse the generic opcode runner compiled from bios-timer-reset-mgba.c.
// This is state after a completed SWI, not clearing-cycle or PPU timing.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-bios-ram-reset-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]);
assert(oracle,"pass compiled bios-timer-reset-mgba.c");
const run=(bin,args)=>execFileSync(bin,args,{encoding:"utf8",cwd:root,timeout:90000}).trim();
const src=d=>fs.readdirSync(d).filter(x=>x.endsWith(".java")).map(x=>path.join(d,x));
const hex=x=>(x>>>0).toString(16).padStart(8,"0");
try{
    const rom=Buffer.alloc(0xa00,255),base=0x08000000,dispcnt=0x04000000;
    rom[0xb2]=0x96;rom.writeUInt32LE(0xea00002e,0);rom.writeUInt32LE(0xeafffffe,0xc0);
    const keys=[],rows=[],results=[],observations=[];
    // Fill endpoints, mirror aliases, and both sides of the IWRAM reservation.
    // tuple = [write address, observed address, owning bit]; a zero bit is
    // reserved memory and must survive every mask in this matrix.
    const samples=[
        [0x02000000,0x02040000,1],[0x0203fffc,0x0207fffc,1],
        [0x03000000,0x03008000,2],[0x03007dfc,0x0300fdfc,2],
        [0x03007e00,0x0300fe00,0],[0x03007ffc,0x0300fffc,0],
        [0x05000000,0x05000400,4],[0x050003fc,0x050007fc,4],
        [0x06000000,0x06020000,8],[0x0600fffc,0x0602fffc,8],
        [0x06010000,0x06018000,8],[0x06017ffc,0x0601fffc,8],
        [0x07000000,0x07000400,16],[0x070003fc,0x070007fc,16],
    ];
    for(const layout of [0x244,0x650])for(const thumb of [false,true]){
        const p=layout+(thumb?0x42:0),arm=[0xe1c100b0,0xe1d100b0,0xe5810000,0xe5910000,0xef010000],
            th=[0x8008,0x8808,0x6008,0x6808,0xdf01];
        const k=arm.map((op,i)=>{
            const at=p+8*i,key=base+at+Number(thumb);keys.push(key);
            if(thumb){rom.writeUInt16LE(th[i],at);rom.writeUInt16LE(0xe7fe,at+2);}
            else{rom.writeUInt32LE(op,at);rom.writeUInt32LE(0xeafffffe,at+4);}
            return key;
        });
        for(const mask of [0,1,2,4,8,16,3,0x1c,0x1f,0x80000000,0x8000001f]){
            rows.push("0 0 0");
            const append=(i,addr,value,expected,where)=>{
                rows.push([hex(k[i]),hex(addr),hex(value)].join(" "));
                results.push(hex(expected));
                observations.push(`${layout}/${thumb}/${hex(mask)} ${where}`);
            };
            const data=i=>(0x1b3a2954^Math.imul(i+1,0x1357a9df))>>>0;
            append(0,dispcnt,0x0180,0x0180,"forced blank before init");
            for(const [i,[write]] of samples.entries())append(2,write,data(i),data(i),"store sample");
            for(const [i,[,read]] of samples.entries())append(3,read,0,data(i),"before "+hex(read));
            append(4,0,mask,mask,"SWI 01");
            append(1,dispcnt,0,0x0080,"forced blank after SWI");
            for(const [i,[,read,bit]] of samples.entries())append(3,read,0,mask&bit?0:data(i),"after "+hex(read));
        }
    }
    const cart=path.join(tmp,"fixture.gba"),matrix=path.join(tmp,"matrix"),profile=path.join(tmp,"profile.json"),
        gen=path.join(tmp,"java"),check=path.join(tmp,"BiosRamMaskReset.java"),classes=path.join(tmp,"classes");
    fs.writeFileSync(cart,rom);fs.writeFileSync(matrix,rows.join("\n")+"\n");
    fs.writeFileSync(profile,JSON.stringify({seeds:keys,relocations:[]}));
    const stock=run(oracle,[cart,matrix]).split("\n");
    assert.equal(stock.length,results.length);
    for(let i=0;i<results.length;i++)assert.equal(stock[i],results[i],"mGBA "+observations[i]);
    run(process.execPath,["tools/recompiler.js",cart,"100","--profile",profile,"--java-dir",gen,
        "--no-cartridge","--audit",path.join(tmp,"audit.json")]);fs.unlinkSync(cart);
    fs.writeFileSync(check,`
package com.gba2apk.game;
import java.nio.file.*;
final class BiosRamMaskReset {
    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        Game g=null;
        for(String line:Files.readAllLines(Paths.get(args[0]))){
            String[] s=line.split(" ");int key=Integer.parseUnsignedInt(s[0],16);
            if(key==0){g=new Game(new byte[0]);continue;}
            g.CPSR=0xdf|((key&1)<<5);g.R[15]=key&~1;
            g.R[0]=Integer.parseUnsignedInt(s[2],16);g.R[1]=Integer.parseUnsignedInt(s[1],16);
            if(Program.run(g,key)<=0)throw new AssertionError("missing operation");
            System.out.printf("%08x%n",g.R[0]);
        }
    }
}`);
    const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
    run(java,["-Xmx260m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),check]);
    const got=run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.BiosRamMaskReset",matrix]).split("\n");
    assert.equal(got.length,results.length);
    for(let i=0;i<results.length;i++)assert.equal(got[i],stock[i],"JVM "+observations[i]);
    console.log("PASS 44 detached RegisterRamReset memory-mask cases: "+results.length+
        " observations matched Java, stock mGBA, and the endpoint model");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
