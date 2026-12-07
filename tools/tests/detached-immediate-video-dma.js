"use strict";
// Stock ARM/Thumb translated stores arm each DMA channel from guest code.
// Java only seeds RAM and checks the effects; no game or cartridge is used.
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-dma-video-"));
function call(bin,args,check=true){
    const r=spawnSync(bin,args,{cwd:tmp,encoding:"utf8",timeout:90000,maxBuffer:4*1024*1024});
    if(check&&(r.error||r.status!==0))throw Error([r.error,r.status,r.stdout,r.stderr].join("\n"));
    return r;
}
try {
    const jav=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
    const file=path.join(tmp,"fixture.gba"),profile=path.join(tmp,"profile.json"),
        gen=path.join(tmp,"generated"),out=path.join(tmp,"classes"),
        probe=path.join(tmp,"ImmediateVideoDma.java"),buf=Buffer.alloc(0x400),seeds=[];
    const w=(p,v)=>buf.writeUInt32LE(v,p),h=(p,v)=>buf.writeUInt16LE(v,p);
    w(0,0xea00002e);buf[0xb2]=0x96;w(0xc0,0xeafffffe);
    [0xe5c10000,0xe1c100b0,0xe5810000,0xe1a00000].forEach((op,i)=>{
        const p=0x100+8*i;w(p,op);w(p+4,0xe12fff1e);seeds.push(0x08000000+p);
    });
    [0x7008,0x8008,0x6008].forEach((op,i)=>{
        const p=0x200+4*i;h(p,op);h(p+2,0x4770);seeds.push(0x08000001+p);
    });
    fs.mkdirSync(gen);fs.mkdirSync(out);fs.writeFileSync(file,buf);
    fs.writeFileSync(profile,JSON.stringify({seeds,relocations:[]}));
    call(process.execPath,[path.join(root,"tools/recompiler.js"),file,"128","--java-dir",gen,"--profile",profile,"--no-cartridge"]);
    fs.unlinkSync(file);
    fs.writeFileSync(probe,`
package com.gba2apk.game;
final class ImmediateVideoDma {
    static final int SRC=0x02040000, DST=0x06020000, IF=0x04000202;
    static boolean mutant;
    static int count;
    static void eq(int a,int b,String reason){
        if(a!=b)throw new AssertionError(reason+" actual="+Integer.toHexString(a)+" expected="+Integer.toHexString(b));
    }
    static void put(Game g,boolean thumb,int width,int p,int value){
        int i=width==1?0:width==2?1:2;
        int key=thumb?0x08000201+4*i:0x08000100+8*i;
        // Equivalent to changing the ARM guest's enabling MMIO store to NOP.
        if(mutant&&!thumb&&width==4&&(p-0x040000b8)%12==0)key=0x08000118;
        g.CPSR=0x1f|(thumb?32:0);g.R[15]=key&~1;g.R[14]=0x080000c0;g.R[0]=value;g.R[1]=p;
        if(Program.run(g,key)==0)throw new AssertionError("guest store not emitted");
        eq(g.R[15],0x080000c0,"guest returned");
    }
    static int byteValue(int i){return (83+i*29)&255;}
    static void fixture(Game g,boolean thumb,int ch,int width,int sm,int dm,int setup,boolean enable,boolean irq){
        final int lanes=64, first=24, words=3;
        final int base=0x040000b0+ch*12;
        for(int i=0;i<lanes;i++){
            g.wb(0x02000000+i,byteValue(i));
            g.wh(0x06000000+(i&~1),0xa5a5);
        }
        // CPU supplies deliberately unaligned addresses in mirrored memory.
        put(g,thumb,4,base,SRC+first+width-1);
        put(g,thumb,4,base+4,DST+first+1);
        int ctrl=(sm<<7)|(dm<<5)|(width==4?0x400:0)|(enable?0x8000:0)|(irq?0x4000:0);
        if(setup==0)put(g,thumb,4,base+8,(ctrl<<16)|words);
        else {
            put(g,thumb,2,base+8,words);
            if(setup==1)put(g,thumb,2,base+10,ctrl);
            else {
                put(g,thumb,1,base+10,ctrl&255);
                eq(g.rb(0x06000000+first),0xa5,"low control lane must not start DMA");
                put(g,thumb,1,base+11,ctrl>>>8);
            }
        }
        int[] reference=new int[lanes];
        java.util.Arrays.fill(reference,0xa5);
        if(enable)for(int i=0;i<words;i++){
            int source=first+(sm==0?i*width:sm==1?-i*width:0);
            int destination=first+(dm==0||dm==3?i*width:dm==1?-i*width:0);
            for(int b=0;b<width;b++)reference[destination+b]=byteValue(source+b);
        }
        for(int i=0;i<lanes;i++){
            eq(g.rb(DST+i),reference[i],"DMA visible mirrored byte");
            eq(g.rb(0x06000000+i),reference[i],"DMA physical video byte");
            eq(g.rb(SRC+i),byteValue(i),"DMA source unchanged");
        }
        eq(g.rh(base+10),ctrl&0x7fff,"immediate DMA retired enable");
        eq(g.rh(IF),enable&&irq?1<<(8+ch):0,"immediate DMA completion IF");
        g.wh(IF,0xffff);
        count++;
    }
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        mutant=args.length!=0;
        if(mutant){fixture(new Game(new byte[0]),false,0,2,0,0,0,true,true);return;}
        for(boolean thumb:new boolean[]{false,true})for(int ch=0;ch<4;ch++){
            Game g=new Game(new byte[0]);
            for(int width:new int[]{2,4})for(int sm=0;sm<3;sm++)for(int dm=0;dm<4;dm++)for(int setup=0;setup<3;setup++){
                fixture(g,thumb,ch,width,sm,dm,setup,true,(sm+dm)%2==0);
            }
            for(int setup=0;setup<3;setup++)fixture(g,thumb,ch,4,1,3,setup,false,true);
        }
        System.out.println("PASS "+count+" detached guest DMA scenarios across four channels");
    }
}
`);
    const sources=p=>fs.readdirSync(p).filter(s=>s.endsWith(".java")).map(s=>path.join(p,s));
    call(jav,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",out,...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),probe]);
    const command=["-Xmx150m","-cp",out,"com.gba2apk.game.ImmediateVideoDma"];
    process.stdout.write(call(jav,command).stdout);
    const neg=call(jav,[...command,"nop-store"],false);
    if(neg.status===0||!neg.stderr.includes("DMA visible mirrored byte"))throw Error("oracle did not detect missing DMA enable\n"+neg.stderr);
    console.log("PASS guest no-store control detected");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
