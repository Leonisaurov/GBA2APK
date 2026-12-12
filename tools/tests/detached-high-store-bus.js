"use strict";
// Unsupported upper address regions do not act as mirrors of the low
// device nibble. Observe canonical memory after original guest writes.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-high-store-bus-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]);
assert(oracle,"pass compiled high-store-bus-mgba.c");
const run=(bin,args)=>execFileSync(bin,args,{encoding:"utf8",cwd:root,timeout:90000}).trim();
const src=d=>fs.readdirSync(d).filter(x=>x.endsWith(".java")).map(x=>path.join(d,x));
const hex=x=>(x>>>0).toString(16).padStart(8,"0");
try{
    const rom=Buffer.alloc(0xa00,255),base=0x08000000,io=0x04000000;
    rom[0xb2]=0x96;rom.writeUInt32LE(0xea00002e,0);rom.writeUInt32LE(0xeafffffe,0xc0);
    const keys=[],rows=[],results=[],observations=[],legacy=[];
    for(const layout of [0x244,0x650])for(const thumb of [false,true]){
        const p=layout+(thumb?0x42:0),arm=[0xe5c10000,0xe1c100b0,0xe5810000,0xe5910000],
            th=[0x7008,0x8008,0x6008,0x6808];
        const k=arm.map((op,i)=>{
            const at=p+8*i,key=base+at+Number(thumb);keys.push(key);
            if(thumb){rom.writeUInt16LE(th[i],at);rom.writeUInt16LE(0xe7fe,at+2);}
            else{rom.writeUInt32LE(op,at);rom.writeUInt32LE(0xeafffffe,at+4);}
            return key;
        });
        const append=(i,addr,value,expected,where,before=expected)=>{
            rows.push([hex(k[i]),hex(addr),hex(value)].join(" "));
            results.push(hex(expected));legacy.push(hex(before));observations.push(where);
        };
        const ww=(a,v)=>append(2,a,v,v,"store32");
        for(const [name,addr] of [["ewram",0x02000120],["iwram",0x03000380],["ie",io+0x200],
            ["palette",0x05000200],["vram",0x06000800],["oam",0x07000100]])
        for(const width of [1,2,4])for(const upper of [0,0x10000000,0x80000000,0xf0000000]){
            rows.push("0 0 0");
            const initial=name==="ie"?0x1234:0x84274361;
            const data=width===1?0x79:width===2?0x3126:name==="ie"?0x3219:0xbecd7629;
            ww(addr,initial);
            const written=width===4?data:width===2?(initial&0xffff0000)|data:
                name==="oam"?initial:name==="palette"||name==="vram"?(initial&0xffff0000)|(data*0x101):
                (initial&0xffffff00)|data;
            append(width>>>1,addr+upper,data,data,"case write");
            append(3,addr,0,upper===0?written:initial,
                `${layout}/${thumb}/${name}/${width}/${hex(upper)}`,written);
        }
    }
    const cart=path.join(tmp,"fixture.gba"),matrix=path.join(tmp,"matrix"),profile=path.join(tmp,"profile.json"),
        gen=path.join(tmp,"java"),check=path.join(tmp,"HighStoreBus.java"),classes=path.join(tmp,"classes");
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
final class HighStoreBus {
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
    const got=run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.HighStoreBus",matrix]).split("\n");
    assert.equal(got.length,results.length);
    const baseline=!!process.env.HIGH_STORE_BASELINE;
    for(let i=0;i<results.length;i++)assert.equal(got[i],baseline?legacy[i]:stock[i],"JVM "+observations[i]);
    assert.equal(legacy.filter((x,i)=>x!==results[i]).length,204);
    console.log(baseline?"BASELINE incorrect upper-address writes in 204 cases":
        "PASS 288 detached ARM/Thumb address/store cases: "+results.length+" observations match stock mGBA");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
