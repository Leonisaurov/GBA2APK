"use strict";
// Noncontended immediate DMA completion and W1C, with CPU IRQ delivery disabled.
// Native oracle executes each original STRH/LDRH/STR/LDR and waits 64 reference
// steps after arming a DMA. Java checks the corresponding settled boundary.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-dma-irq-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]);
assert(oracle,"pass compiled dma-irq-pending-mgba.c");
const run=(bin,args)=>execFileSync(bin,args,{encoding:"utf8",cwd:root,timeout:90000}).trim();
const src=d=>fs.readdirSync(d).filter(x=>x.endsWith(".java")).map(x=>path.join(d,x));
const hex=x=>(x>>>0).toString(16).padStart(8,"0");
try{
    const rom=Buffer.alloc(0xa00,255),base=0x08000000,io=0x04000000,
        ie=io+0x200,irq=ie+2,ime=ie+8,source=0x02000120,dst=0x03000380;
    rom[0xb2]=0x96;rom.writeUInt32LE(0xea00002e,0);rom.writeUInt32LE(0xeafffffe,0xc0);
    const keys=[],rows=[],results=[],observations=[];
    for(const layout of [0x244,0x650])for(const thumb of [false,true]){
        const p=layout+(thumb?0x42:0),arm=[0xe1c100b0,0xe1d100b0,0xe5810000,0xe5910000],
            th=[0x8008,0x8808,0x6008,0x6808];
        const k=arm.map((op,i)=>{
            const at=p+8*i,key=base+at+Number(thumb);keys.push(key);
            if(thumb){rom.writeUInt16LE(th[i],at);rom.writeUInt16LE(0xe7fe,at+2);}
            else{rom.writeUInt32LE(op,at);rom.writeUInt32LE(0xeafffffe,at+4);}
            return key;
        });
        const append=(i,addr,value,wait,expected,where)=>{
            rows.push([hex(k[i]),hex(addr),hex(value),wait].join(" "));
            results.push(hex(expected));observations.push(where);
        };
        const wh=(a,v,w=0)=>append(0,a,v,w,v,"store16");
        const rh=(a,v,l)=>append(1,a,0,0,v,l);
        const ww=(a,v,w=0)=>append(2,a,v,w,v,"store32");
        const rw=(a,v,l)=>append(3,a,0,0,v,l);
        for(let ch=0;ch<4;ch++)for(const request of [false,true])for(const pairedWrite of [false,true]){
            rows.push("0 0 0 0");
            const other=(ch+1)&3,bit=1<<(8+ch),otherBit=1<<(8+other);
            const diagnostic=`${layout}/${thumb}/${ch}/${request}/${pairedWrite}`;
            const dma=(slot,src,dest,on)=>{
                const a=io+0xb0+12*slot;
                ww(a,src);ww(a+4,dest);ww(a+8,on?0xc0000001:0x80000001,64);
                rh(a+10,on?0x4000:0,"DMA cleared enable "+diagnostic);
            };
            wh(ime,0);wh(ie,0);
            ww(source,0xc4687e12);ww(dst,0x89abcdef);
            dma(ch,source,dst,request);dma(other,source+2,dst+2,true);
            const pending=otherBit|(request?bit:0);
            rw(dst,0xc4687e12,"two DMA payloads "+diagnostic);
            rh(irq,pending,"IF visible despite IE/IME disabled "+diagnostic);
            if(pairedWrite)ww(ie,bit<<16|otherBit);
            else{wh(ie,otherBit);wh(irq,bit);}
            rw(ie,otherBit<<16|otherBit,"only selected IF ACKs "+diagnostic);
            wh(irq,0xc000);rh(irq,otherBit,"reserved masks cannot erase pending "+diagnostic);
            wh(irq,otherBit);rw(ie,otherBit,"all requests acknowledged "+diagnostic);
        }
    }
    const cart=path.join(tmp,"fixture.gba"),matrix=path.join(tmp,"matrix"),profile=path.join(tmp,"profile.json"),
        gen=path.join(tmp,"java"),check=path.join(tmp,"DmaPending.java"),classes=path.join(tmp,"classes");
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
final class DmaPending {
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
    const got=run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.DmaPending",matrix]).split("\n");
    assert.equal(got.length,results.length);
    for(let i=0;i<results.length;i++)assert.equal(got[i],stock[i],"JVM "+observations[i]);
    console.log("PASS 64 ARM/Thumb DMA IRQ cases (two relocations): "+results.length+" Java no-ROM results match mGBA");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
