"use strict";
// BIOS bit 7 clears reload/control and stops the timer without erasing
// a loaded counter. Probe slow timers far from any tick/overflow.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-bios-timer-reset-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]);
assert(oracle,"pass compiled bios-timer-reset-mgba.c");
const run=(bin,args)=>execFileSync(bin,args,{encoding:"utf8",cwd:root,timeout:90000}).trim();
const src=d=>fs.readdirSync(d).filter(x=>x.endsWith(".java")).map(x=>path.join(d,x));
const hex=x=>(x>>>0).toString(16).padStart(8,"0");
try{
    const rom=Buffer.alloc(0xa00,255),base=0x08000000,io=0x04000000,
        ram=0x03000400;
    rom[0xb2]=0x96;rom.writeUInt32LE(0xea00002e,0);rom.writeUInt32LE(0xeafffffe,0xc0);
    const keys=[],rows=[],results=[],observations=[],legacy=[];
    for(const layout of [0x244,0x650])for(const thumb of [false,true]){
        const p=layout+(thumb?0x42:0),arm=[0xe1c100b0,0xe1d100b0,0xe5810000,0xe5910000,0xef010000],
            th=[0x8008,0x8808,0x6008,0x6808,0xdf01];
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
        const wh=(a,v)=>append(0,a,v,v,"store16");
        const rh=(a,v,l,b=v)=>append(1,a,0,v,l,b);
        const ww=(a,v)=>append(2,a,v,v,"store32");
        const rw=(a,v,l)=>append(3,a,0,v,l);
        for(let ch=0;ch<4;ch++)for(const state of [0,1,2])for(const mask of [0,0x80]){
            rows.push("0 0 0");
            const first=0x4000+ch,second=0x5120+ch,t=io+0x100+4*ch,ctl=0x83;
            const diag=`${layout}/${thumb}/${ch}/${state}/${mask}`;
            ww(ram,0xf188a603);wh(t,first);
            if(state!==0)wh(t+2,ctl);
            if(state===1)wh(t+2,0);
            wh(t,second);
            const live=state===0?0:first,enabled=state===2;
            rh(t,live,"pre-reset "+diag);
            append(4,0,mask,mask,"SWI 01");
            rw(ram,0xf188a603,"IWRAM untouched "+diag);
            rh(t,live,"stopped count retained "+diag,mask?0:live);
            rh(t+2,mask||!enabled?0:ctl,"timer control "+diag);
            wh(t+2,0);wh(t+2,ctl);
            rh(t,mask?0:second,"next enable uses reload "+diag);
        }
    }
    const cart=path.join(tmp,"fixture.gba"),matrix=path.join(tmp,"matrix"),profile=path.join(tmp,"profile.json"),
        gen=path.join(tmp,"java"),check=path.join(tmp,"BiosTimerReset.java"),classes=path.join(tmp,"classes");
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
final class BiosTimerReset {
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
    const got=run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.BiosTimerReset",matrix]).split("\n");
    assert.equal(got.length,results.length);
    const baseline=!!process.env.BIOS_TIMER_RESET_BASELINE;
    for(let i=0;i<results.length;i++)assert.equal(got[i],baseline?legacy[i]:stock[i],"JVM "+observations[i]);
    assert.equal(legacy.filter((x,i)=>x!==results[i]).length,32);
    console.log(baseline?"BASELINE 32 loaded timer counters incorrectly reset":
        "PASS 96 detached ARM/Thumb RegisterRamReset timer cases: "+results.length+" observations match stock mGBA");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
