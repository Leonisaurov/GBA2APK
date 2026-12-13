"use strict";
// Run with mandatory native oracle compiled from timer-hot-divider-mgba.c.
// Stock CPU retire intervals bound the effect; Java replays those intervals
// explicitly to isolate the device from default AOT block cycle estimates.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
assert(oracle,"pass the stock mGBA oracle binary");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-timer-hot-divider-"));
const run=(bin,args)=>execFileSync(bin,args,{encoding:"utf8",cwd:root,timeout:90000}).trim();
const src=d=>fs.readdirSync(d).filter(x=>x.endsWith(".java")).map(x=>path.join(d,x));
try{
    const rom=Buffer.alloc(0xa00,255),B=0x08000000,seeds=[],matrix=[];
    rom[0xb2]=0x96;rom.writeUInt32LE(0xea00002e,0);rom.writeUInt32LE(0xeafffffe,0xc0);
    for(const layout of [0x244,0x640])for(const thumb of [false,true]){
        const p=layout+(thumb?0x42:0),store=B+p+Number(thumb),read=store+8;
        seeds.push(store,read);
        if(thumb){
            rom.writeUInt16LE(0x8008,p);rom.writeUInt16LE(0xe7fe,p+2);
            rom.writeUInt16LE(0x8808,p+8);rom.writeUInt16LE(0xe7fe,p+10);
        }else{
            rom.writeUInt32LE(0xe1c100b0,p);rom.writeUInt32LE(0xeafffffe,p+4);
            rom.writeUInt32LE(0xe1d100b0,p+8);rom.writeUInt32LE(0xeafffffe,p+12);
        }
        for(const channel of [0,1,2,3])for(const rate of [0,1,2,3])for(const wait of [31,43,51])
            matrix.push([store.toString(16),read.toString(16),wait,rate,channel].join(" "));
    }
    const cart=path.join(tmp,"generated.gba"),profile=path.join(tmp,"profile.json"),
        vectors=path.join(tmp,"vectors"),gen=path.join(tmp,"java"),classes=path.join(tmp,"classes"),
        test=path.join(tmp,"TimerHotDivider.java");
    fs.writeFileSync(cart,rom);fs.writeFileSync(vectors,matrix.join("\n")+"\n");
    fs.writeFileSync(profile,JSON.stringify({seeds,relocations:[]}));
    run(process.execPath,["tools/recompiler.js",cart,"100","--profile",profile,"--java-dir",gen,
        "--no-cartridge","--audit",path.join(tmp,"audit.json")]);
    const stock=run(oracle,[cart,vectors]).split("\n").map(line=>line.split(" ").map(Number));
    assert.equal(stock.length,matrix.length);
    fs.unlinkSync(cart);
    fs.writeFileSync(vectors,matrix.map((line,i)=>line+" "+stock[i][2]).join("\n")+"\n");
    fs.writeFileSync(test,`
package com.gba2apk.game;
import java.nio.file.*;
import java.lang.reflect.Method;
final class TimerHotDivider {
    static int op(Game g,int key,int addr,int word){
        g.R[15]=key&~1;g.CPSR=0xdf|((key&1)<<5);g.R[0]=word;g.R[1]=addr;
        if(Program.run(g,key)<=0)throw new AssertionError("missing guest op");
        return g.R[0];
    }
    public static void main(String[] a)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        Method apply=Game.class.getDeclaredMethod("advance",int.class);apply.setAccessible(true);
        for(String line:Files.readAllLines(Paths.get(a[0]))){
            String[] p=line.split(" ");
            int st=Integer.parseInt(p[0],16),ld=Integer.parseInt(p[1],16),
                wait=Integer.parseInt(p[2]),rate=Integer.parseInt(p[3]),chan=Integer.parseInt(p[4]),
                post=Integer.parseInt(p[5]);
            int TIMER=0x04000100+4*chan;
            Game g=new Game(new byte[0]);
            op(g,st,TIMER,0x4000);op(g,st,TIMER+2,0x80|rate);
            apply.invoke(g,wait);
            int before=op(g,ld,TIMER,0);
            op(g,st,TIMER+2,0x80);
            apply.invoke(g,post);
            int after=op(g,ld,TIMER,0);
            System.out.printf("%d %d%n",before,after);
        }
    }
}`);
    const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
    run(java,["-Xmx260m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),test]);
    const guest=run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.TimerHotDivider",vectors])
        .split("\n").map(line=>line.split(" ").map(Number));
    assert.equal(guest.length,matrix.length);
    let oldViolations=0;
    for(let i=0;i<matrix.length;i++){
        const [, ,wait,rate,channel]=matrix[i].split(" ").map(Number);
        const [before,after,window]=stock[i],[j0,j1]=guest[i];
        assert(before>=0x4000&&before<0x4100);
        assert(after>=before&&after-before<=window+(rate===1?1:0),"stock retroactively counted elapsed time: "+matrix[i]+" "+stock[i]);
        const delta=j1-j0;
        if(delta>window)oldViolations++;
        if(process.env.TIMER_HIGH_BASELINE)
            assert.equal(delta,window+(channel===0||rate===0?0:wait),"baseline residual signature");
        else if(process.env.TIMER_BASELINE)
            assert.equal(delta,window+(rate===0?0:wait),"pre-Timer0-fix residual signature");
        else assert.equal(delta,window,"old phase retroactively reinterpreted: "+matrix[i]);
    }
    assert.equal(oldViolations,process.env.TIMER_HIGH_BASELINE?108:process.env.TIMER_BASELINE?144:0);
    console.log("Four independent timers, live /1 switch: "+matrix.length+
        " stock ARM/Thumb probes, two relocations, "+oldViolations+" Java retroactive-credit violations");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
