"use strict";
// Diagnostic only: high-address CPU reads from the initialized ROM prefetch
// corridor. The host model is specifically mGBA 0.10.5's GBALoadBad in ROM.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-high-read-bus-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]);
const expectStock=process.env.HIGH_READ_EXPECT_STOCK==="1",strict=process.env.HIGH_READ_STRICT==="1";
assert(!strict||!expectStock,"strict diagnostic is not a stock bus model");
if(expectStock)assert(oracle,"strict parity requires a stock oracle");
const run=(bin,args)=>execFileSync(bin,args,{encoding:"utf8",cwd:root,timeout:90000}).trim();
const src=d=>fs.readdirSync(d).filter(x=>x.endsWith(".java")).map(x=>path.join(d,x));
const hex=x=>(x>>>0).toString(16).padStart(8,"0");
try{
    const rom=Buffer.alloc(0xa00,255),base=0x08000000;
    const ror=(x,n)=>((x>>>n)|(x<<((32-n)&31)))>>>0;
    const read=(x,w,l)=>w===4?ror(x,l*8):
        w===2?ror((x>>>((l&2)*8))&65535,(l&1)*8):(x>>>(l*8))&255;
    rom[0xb2]=0x96;rom.writeUInt32LE(0xea00002e,0);rom.writeUInt32LE(0xeafffffe,0xc0);
    const keys=[],rows=[],results=[],legacy=[],observations=[],interesting=[];
    for(const [id,layout] of [0x244,0x650].entries())for(const thumb of [false,true]){
        const p=layout+(thumb?0x42:0),arm=[0xe5d10000,0xe1d100b0,0xe5910000,0xe5810000],
            th=[0x7808,0x8808,0x6808,0x6008],next=thumb?(id?0x265a:0x2675):(id?0xe3a09256:0xe3a0917b),
            pipeline=thumb?next|next<<16:next;
        const k=arm.map((op,i)=>{
            const at=p+16*i,key=base+at+Number(thumb);keys.push(key);
            if(thumb){
                rom.writeUInt16LE(th[i],at);rom.writeUInt16LE(0x46c0,at+2);
                rom.writeUInt16LE(next,at+4);rom.writeUInt16LE(0xe7fe,at+6);
            }else{
                rom.writeUInt32LE(op,at);rom.writeUInt32LE(0xe1a0c00c,at+4);
                rom.writeUInt32LE(next,at+8);rom.writeUInt32LE(0xeafffffe,at+12);
            }
            return key;
        });
        const append=(i,addr,val,want,base,tag)=>{
            rows.push([hex(k[i]),hex(addr),hex(val)].join(" "));
            results.push(hex(want));legacy.push(hex(base));observations.push(tag);
        };
        for(const [name,low] of [["EWRAM",0x02000120],["IWRAM",0x03000380]]){
            rows.push("0 0 0");
            const sentinel=id?0x9b52c141:0x81b9c645;
            append(3,low,sentinel,sentinel,sentinel,"seed");
            for(const [op,width] of [1,2,4].entries())for(const lane of [0,1,2,3])
            for(const upper of [0,0x10000000,0x80000000,0xf0000000]){
                const tag=`${layout}/${thumb}/${name}/${width}/${lane}/${hex(upper)}`;
                const old=read(sentinel,width,lane),want=read(upper?pipeline:sentinel,width,lane);
                append(op,low+upper+lane,0,want,old,tag);
                if(upper===0x10000000&&width===4&&lane===0)interesting.push(observations.length-1);
            }
        }
    }
    const cart=path.join(tmp,"fixture.gba"),matrix=path.join(tmp,"matrix"),profile=path.join(tmp,"profile.json"),
        gen=path.join(tmp,"java"),check=path.join(tmp,"HighReadBus.java"),classes=path.join(tmp,"classes");
    fs.writeFileSync(cart,rom);fs.writeFileSync(matrix,rows.join("\n")+"\n");
    fs.writeFileSync(profile,JSON.stringify({seeds:keys,relocations:[]}));
    const stock=oracle?run(oracle,[cart,matrix]).split("\n"):null;
    if(stock){
        assert.equal(stock.length,results.length);
        for(let i=0;i<results.length;i++)assert.equal(stock[i],results[i],"mGBA "+observations[i]);
    }
    if(strict){
        const refused=require("node:child_process").spawnSync(process.execPath,["tools/recompiler.js",
            cart,"100","--java-dir",gen,"--no-cartridge","--strict-high-cpu-reads"],{cwd:root,encoding:"utf8"});
        assert.notEqual(refused.status,0);
        assert.match(refused.stderr,/requiere --java-dir --no-cartridge --audit/);
        assert(!fs.existsSync(gen),"invalid mode must not emit Java");
    }
    const audit=path.join(tmp,"audit.json");
    run(process.execPath,["tools/recompiler.js",cart,"100","--profile",profile,"--java-dir",gen,
        "--no-cartridge","--audit",audit,...(strict?["--strict-high-cpu-reads"]:[])]);
    const audited=JSON.parse(fs.readFileSync(audit,"utf8"));
    assert.equal(audited.highCpuReads?.mode,strict?"fail-closed":undefined);
    fs.unlinkSync(cart);
    fs.writeFileSync(check,`
package com.gba2apk.game;
import java.nio.file.*;
final class HighReadBus {
    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        Game g=null;
        for(String line:Files.readAllLines(Paths.get(args[0]))){
            String[] s=line.split(" ");int key=Integer.parseUnsignedInt(s[0],16);
            if(key==0){g=new Game(new byte[0]);continue;}
            g.CPSR=0xdf|((key&1)<<5);g.R[15]=key&~1;
            g.R[0]=Integer.parseUnsignedInt(s[2],16);g.R[1]=Integer.parseUnsignedInt(s[1],16);
            try{
                if(Program.run(g,key)<=0)throw new AssertionError("missing operation");
            }catch(IllegalStateException e){
                int address=g.R[1],mode=key&1;
                String why=(mode==1?"Thumb":"ARM")+" PC=0x"+Integer.toHexString(key&~1)+
                    " dirección=0x"+Integer.toHexString(address);
                if(args.length!=2||(address>>>28)==0||!e.getMessage().contains(why)||g.R[0]!=0)throw e;
                System.out.println("refused");
                continue;
            }
            System.out.printf("%08x%n",g.R[0]);
        }
    }
}`);
    const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
    run(java,["-Xmx260m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),check]);
    const got=run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.HighReadBus",matrix,...(strict?["strict"]:[])]).split("\n");
    assert.equal(got.length,results.length);
    if(strict){
        for(let i=0;i<results.length;i++)
            assert.equal(got[i],legacy[i]!==results[i]?"refused":results[i],"strict JVM "+observations[i]);
        assert.equal(got.filter(x=>x==="refused").length,288);
        console.log("HIGH_READ_STRICT 288 exact CPU refusal diagnostics; all 96 low controls unchanged");
        return;
    }
    for(let i=0;i<results.length;i++)assert.equal(got[i],expectStock?stock[i]:legacy[i],"JVM "+observations[i]);
    const count=got.filter((x,i)=>x!==results[i]).length;
    assert.equal(count,expectStock?0:288);
    for(const i of interesting)
        console.log(observations[i]+" stock/model="+results[i]+" Java="+got[i]);
    console.log("HIGH_READ_DIAGNOSTIC 384 reads, "+count+" mismatches, native stock="+(stock?"verified":"not run")+
        "; no production policy for high reads is enabled");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
