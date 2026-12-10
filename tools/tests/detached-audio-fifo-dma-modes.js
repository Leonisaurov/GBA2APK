"use strict";
// Guest MMIO uses stock AOT. The queue oracle models only sample ordering
// and source accesses, not physical DMA arbitration or Android audio.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-fifo-dma-modes-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
function run(bin,args,check=true){
    const r=spawnSync(bin,args,{cwd:tmp,encoding:"utf8",timeout:90000});
    if(r.error)throw r.error;
    if(check)assert.equal(r.status,0,r.stdout+r.stderr);
    return r;
}
const sources=d=>fs.readdirSync(d).filter(f=>f.endsWith(".java")).map(f=>path.join(d,f));
function fixture(thumb){
    const rom=Buffer.alloc(0x400,255), keys=[], base=thumb?0x242:0x13c,
        step=thumb?4:8, rd=thumb?4:2, rn=thumb?5:3;
    rom[0xb2]=0x96;rom.writeUInt32LE(0xea00002e,0);rom.writeUInt32LE(0xeafffffe,0xc0);
    const ops=thumb?[0x7000,0x8000,0x6000,0x7800,0x8800,0x6800]:
        [0xe5c00000,0xe1c000b0,0xe5800000,0xe5d00000,0xe1d000b0,0xe5900000];
    ops.forEach((op,i)=>{
        const p=base+i*step;
        if(thumb){rom.writeUInt16LE(op|(rn<<3)|rd,p);rom.writeUInt16LE(0x4770,p+2);}
        else{rom.writeUInt32LE((op|(rn<<16)|(rd<<12))>>>0,p);rom.writeUInt32LE(0xe12fff1e,p+4);}
        keys.push(0x08000000+p+Number(thumb));
    });
    const d=fs.mkdtempSync(path.join(tmp,"fixture-")),romFile=path.join(d,"fixture.gba"),
        profile=path.join(d,"profile.json"),gen=path.join(d,"gen"),cls=path.join(d,"cls"),probe=path.join(d,"FifoModes.java");
    fs.writeFileSync(romFile,rom);fs.writeFileSync(profile,JSON.stringify({seeds:keys,relocations:[]}));
    run(process.execPath,[path.join(root,"tools/recompiler.js"),romFile,"96","--java-dir",gen,"--profile",profile,"--no-cartridge"]);
    fs.unlinkSync(romFile);
    fs.writeFileSync(probe,`
package com.gba2apk.game;
import java.lang.reflect.Method;
import java.util.ArrayDeque;
import java.util.ArrayList;
final class FifoModes {
    static final int IO=0x04000000, START=0x03000300, IF=IO+0x202, RD=${rd}, RN=${rn};
    static final boolean THUMB=${thumb};
    static final int[] KEY={${keys.join(",")}};
    static Method advance;
    static String mutant="";
    static int cases, checks;
    static int word(int addr){
        int n=(addr-START)/4;
        return (0xb920e567+n*0x709110d)^((n&3)<<23);
    }
    static final class QueueReference {
        final ArrayDeque<Integer> words=new ArrayDeque<Integer>();
        int bytes, shifted, src, stride, refillCount;
        boolean enabled, repeat;
        final ArrayList<Integer> accesses=new ArrayList<Integer>();
        int sample(){
            boolean requests=words.size()<4;
            if(bytes==0&&!words.isEmpty()){shifted=words.remove();bytes=4;}
            int value=bytes==0?0:(byte)shifted;
            if(bytes!=0){shifted>>>=8;bytes--;}
            if(requests&&enabled){
                for(int i=0;i<4;i++){accesses.add(src);words.add(word(src));src+=stride;}
                refillCount++;
                enabled=repeat;
            }
            return 128*value;
        }
    }
    static void eq(int actual,int expect,String where){
        checks++;
        if(actual!=expect)throw new AssertionError(where+" actual="+Integer.toHexString(actual)+" expected="+Integer.toHexString(expect));
    }
    static int guest(Game g,boolean read,int w,int a,int v){
        int k=KEY[(read?3:0)+(w==1?0:w==2?1:2)];
        g.CPSR=0x1f|(THUMB?32:0);g.R[15]=k&~1;g.R[14]=0x080000c0;g.R[RD]=v;g.R[RN]=a;
        if(Program.run(g,k)==0)throw new AssertionError("missing translated MMIO");
        eq(g.R[15],0x080000c0,"guest return");
        return g.R[RD];
    }
    static void put(Game g,int width,int address,int value){guest(g,false,width,address,value);}
    static int get(Game g,int address){return guest(g,true,2,address,0);}
    static void scenario(int fifo,int mode,boolean repeat,boolean preload)throws Exception{
        Game g=new Game(new byte[0]); QueueReference ref=new QueueReference();
        ref.src=START+(mode==1?0xc0:0x20);
        ref.stride=mode==0?4:mode==1?-4:0;
        ref.enabled=true;ref.repeat=repeat;
        for(int i=0;i<128;i++)g.ww(START+4*i,word(START+4*i));
        int channel=1+fifo, off=IO+0xb0+12*channel, dest=IO+0xa0+4*fifo;
        ArrayList<Integer> observed=new ArrayList<Integer>();
        g.wordObserver=(read,address,value)->{if(read&&address>=START&&address<START+512)observed.add(address);};
        put(g,2,IO+0x84,0x80);
        put(g,2,IO+0x82,fifo==0?0x0304:0x7008); // A clocks on TM0; B only on cascaded TM1.
        if(preload)for(int i=0;i<4;i++){int data=word(START+4*(i+5));put(g,4,dest,data);ref.words.add(data);}
        put(g,4,off,ref.src+1);
        put(g,4,off+4,dest);
        int control=0xf000|(repeat?0x200:0)|(mode<<7);
        put(g,4,off+8,((mutant.equals("no-enable")?control&0x7fff:control)<<16)|1);
        // Start Timer 0 after configuring its consumer. TM1 cascades once per two TM0 wraps.
        if(fifo==1)put(g,4,IO+0x104,0x0084fffe);
        put(g,4,IO+0x100,0x0080fff8);
        short[] pcm=new short[4];
        int previous=0;
        for(int event=0;event<40;event++){
            int period=(fifo+1)*8;
            if(event==0){
                advance.invoke(g,period-1);
                eq(g.drainAudio(pcm),0,"no sample before matching timer");
                eq(observed.size(),0,"no source before matching timer");
            }
            advance.invoke(g,event==0?1:period);
            int expect=ref.sample();
            eq(g.drainAudio(pcm),1,"one sample per timer");
            eq(pcm[0],expect,"FIFO byte order and request edge");
            if(!observed.equals(ref.accesses))throw new AssertionError("source word trace "+observed+" versus "+ref.accesses);
            checks++;
            int bits=(ref.enabled?0x8000:0)|(control&0x7fff)|0x0440;
            eq(get(g,off+10),bits,"forced fixed destination and 32-bit width; one-shot retires enable");
            eq(get(g,IF),ref.refillCount!=previous?1<<(8+channel):0,"DMA completion IF");
            // Ack stays separate from the timer edge, not a hidden host mutation.
            put(g,2,IF,1<<(8+channel));previous=ref.refillCount;
        }
        cases++;
    }
    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached output required");
        advance=Game.class.getDeclaredMethod("advance",int.class);advance.setAccessible(true);
        if(args.length>0){mutant=args[0];scenario(THUMB?1:0,0,false,false);return;}
        for(int fifo=0;fifo<2;fifo++)for(int m=0;m<3;m++)
            for(boolean repeat:new boolean[]{false,true})for(boolean preload:new boolean[]{false,true})scenario(fifo,m,repeat,preload);
        System.out.println("PASS "+cases+" FIFO DMA modes, "+checks+" checks, Thumb="+THUMB);
    }
}
`);
    run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
        "-d",cls,...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),probe]);
    const cmd=["-cp",cls,"com.gba2apk.game.FifoModes"];
    console.log(run(java,cmd).stdout.trim());
    const r=run(java,[...cmd,"no-enable"],false);
    assert(r.status!==0&&r.stderr.includes("source word trace"),"oracle missed disabled DMA\n"+r.stderr);
}
try{
    fixture(false);fixture(true);
    console.log("PASS disabled DMA source-word trace controls");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
