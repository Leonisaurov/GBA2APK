"use strict";
// Guest ARM/Thumb MMIO uses stock AOT. Only SOUND1CNT_X and SOUND2CNT_H
// readback is modeled here; SOUND3/4 are nonregression controls, not oracles.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-square-readback-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
function run(cmd,args){
    const flags=cmd===java?["-XX:-UsePerfData",...args]:args;
    const r=spawnSync(cmd,flags,{cwd:root,timeout:45000,encoding:"utf8"});
    if(r.error)throw r.error;
    assert.equal(r.status,0,r.stdout+r.stderr);return r.stdout.trim();
}
const sources=dir=>fs.readdirSync(dir).filter(n=>n.endsWith(".java")).map(n=>path.join(dir,n));
const fixture=Buffer.alloc(0x400,255),keys=[];
fixture[0xb2]=0x96;fixture.writeUInt32LE(0xea00002e,0);fixture.writeUInt32LE(0xeafffffe,0xc0);
for(const thumb of [false,true]){
    const ops=thumb?[0x7001,0x8001,0x6001,0x7801,0x8801,0x6801]:
        [0xe5c01000,0xe1c010b0,0xe5801000,0xe5d01000,0xe1d010b0,0xe5901000];
    ops.forEach((op,i)=>{
        const p=(thumb?0x240:0x140)+i*(thumb?4:8);
        if(thumb){fixture.writeUInt16LE(op,p);fixture.writeUInt16LE(0x4770,p+2);}
        else{fixture.writeUInt32LE(op,p);fixture.writeUInt32LE(0xe12fff1e,p+4);}
        keys.push(0x08000000+p+Number(thumb));
    });
}
const probe=`
package com.gba2apk.game;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
final class SquareReadback {
    static final int[] KEY={${keys.join(",")}};
    static final int[] VAL={0,0x3aa,0x7ff,0x4001,0x47ff,0x8123,0xffff};
    static final int IO=0x04000000;
    static int checks;
    static void eq(int a,int b,String why){
        checks++;
        if(a!=b)throw new AssertionError(why+" got "+Integer.toHexString(a)+" expected "+Integer.toHexString(b));
    }
    static int guest(Game g,boolean t,boolean read,int width,int off,int v){
        int key=KEY[(t?6:0)+(read?3:0)+width];
        g.CPSR=0xdf|(t?32:0);g.R[15]=key&~1;g.R[14]=0x080000c0;
        g.R[0]=IO+off;g.R[1]=v;
        if(Program.run(g,key)==0)throw new AssertionError("missing original translated load/store");
        eq(g.R[15],0x080000c0,"native return");
        return g.R[1];
    }
    static void write(Game g,boolean t,int width,int off,int v){guest(g,t,false,width,off,v);}
    static int read(Game g,boolean t,int width,int off){return guest(g,t,true,width,off,0);}
    static int raw(Game g,int off){return (g.io[off]&255)|(g.io[off+1]&255)<<8;}
    static void directed(boolean t)throws Exception {
        Game g=new Game(new byte[0]);
        write(g,t,0,0x84,0x80);
        // Neighboring wave/noise controls retain their own independent latches.
        write(g,t,1,0x74,0x4543);write(g,t,1,0x7c,0x40b7);
        for(int off:new int[]{0x64,0x6c})for(int v:VAL)for(int mode=0;mode<3;mode++){
            if(mode==0){write(g,t,0,off,v&255);write(g,t,0,off+1,v>>>8);}
            else write(g,t,mode,off,v); // halfword and aligned word stores
            eq(raw(g,off),v&0x47ff,"preserve internal frequency/length");
            eq(read(g,t,0,off),0,"write-only low frequency bits");
            eq(read(g,t,0,off+1),(v>>>8)&0x40,"readable high length bit only");
            eq(read(g,t,1,off),v&0x4000,"halfword control view");
            eq(read(g,t,2,off),v&0x4000,"word view with unchanged zero adjacent halfword");
            eq(raw(g,0x74),0x4543,"unmodified wave frequency latch");
            eq(read(g,t,1,0x74),0x4000,"masked wave control view");
            eq(read(g,t,1,0x7c),0x40b7,"unmodified SOUND4CNT_H");
        }
        write(g,t,1,0x62,0xf080);write(g,t,1,0x68,0xf080);
        write(g,t,1,0x64,0x87ff);write(g,t,1,0x6c,0x87fe);
        eq(read(g,t,1,0x64),0,"frequency hidden even while playing");
        eq(read(g,t,1,0x6c),0,"second frequency hidden even while playing");
        Method advance=Game.class.getDeclaredMethod("advanceSquare",int.class);advance.setAccessible(true);
        Field p=Game.class.getDeclaredField("squarePhase");p.setAccessible(true);
        int[] phase=(int[])p.get(g);
        advance.invoke(g,16);eq(phase[0],1,"first 16-cycle period");eq(phase[1],0,"second 32-cycle period");
        advance.invoke(g,16);eq(phase[0],2,"first frequency still advancing");eq(phase[1],1,"second frequency still advancing");
    }
    public static void main(String[] args)throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached output required");
        directed(false);directed(true);
        System.out.println("PASS ARM/Thumb square frequency guest view: "+checks+" checks, unchanged phase and SOUND3/4 controls");
    }
}
`;
try{
    const cart=path.join(tmp,"guest.gba"),gen=path.join(tmp,"gen"),classes=path.join(tmp,"classes"),
        profile=path.join(tmp,"profile.json"),file=path.join(tmp,"SquareReadback.java");
    fs.writeFileSync(cart,fixture);fs.writeFileSync(file,probe);
    fs.writeFileSync(profile,JSON.stringify({seeds:keys,relocations:[]}));
    run(process.execPath,["tools/recompiler.js",cart,"80","--profile",profile,"--java-dir",gen,"--no-cartridge"]);
    fs.unlinkSync(cart);
    run(java,["-Xmx112m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),file]);
    console.log(run(java,["-Xmx64m","-cp",classes,"com.gba2apk.game.SquareReadback"]));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
