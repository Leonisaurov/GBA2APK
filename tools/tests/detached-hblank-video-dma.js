"use strict";
// Synthetic ARM/Thumb MMIO stores lower through the ordinary Java backend.
// The unmodified frame loop runs each HBlank; the oracle predicts only
// relative phases and each transferred lane, not a hardware cycle count.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {spawnSync}=require("node:child_process"),{translateARM,translateThumb}=require("../arm");
const emit=require("../java_backend"),root=path.resolve(__dirname,"../.."),temp=fs.mkdtempSync(path.join(os.tmpdir(),"hblank-video-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const run=args=>{
    const a=spawnSync(java,args,{encoding:"utf8",timeout:90000,maxBuffer:4*1024*1024});
    if(a.error)throw a.error;
    assert.equal(a.status,0,a.stdout+a.stderr);
    return a.stdout.trim();
};
const files=d=>fs.readdirSync(d).filter(f=>f.endsWith(".java")).map(f=>path.join(d,f));
const reset=0x08000300,arm=0x08000100,thumb=0x08000200;
const armOps=[0xe5c10000,0xe1c100b0,0xe5810000],thumbOps=[0x7008,0x8008,0x6008];
const fix=x=>x.replaceAll("goto gba_dispatch;","return;");
try{
    const gen=path.join(temp,"gen"),cls=path.join(temp,"classes"),source=path.join(temp,"HBlankVideoDmaProbe.java");
    const rom=Buffer.alloc(0x400,0xff),rows=[];
    const add=(key,lines)=>rows.push({key,lines:lines.map(fix),ninstr:lines.length,succs:[]});
    const idle=[];
    for(let i=0;i<32;i++){
        const at=reset+4*i,op=i===31?0xeaffffdf:0xe1a08008;
        rom.writeUInt32LE(op,at&0xffffff);
        idle.push(translateARM(op,at));
    }
    add(reset,idle);
    armOps.forEach((op,i)=>{
        const at=arm+8*i;
        rom.writeUInt32LE(op,at&0xffffff);rom.writeUInt32LE(0xe12fff1e,(at+4)&0xffffff);
        add(at,[translateARM(op,at),translateARM(0xe12fff1e,at+4)]);
    });
    thumbOps.forEach((op,i)=>{
        const at=thumb+4*i;
        rom.writeUInt16LE(op,at&0xffffff);rom.writeUInt16LE(0x4770,(at+2)&0xffffff);
        add(at|1,[translateThumb(op,at),translateThumb(0x4770,at+2)]);
    });
    emit(gen,rom,reset,rows,true,false);
    fs.writeFileSync(source,`
package com.gba2apk.game;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
final class HBlankVideoDmaProbe {
  static final int SRC=0x02040000, DISP=0x04000004, LINE=0x04000006, IF=0x04000202;
  static int scenarios,checks;
  static class TwoTransfers extends RuntimeException {}
  static void eq(int actual,int expected,String label){
    if(actual!=expected)throw new AssertionError(label+" scenario="+scenarios+" actual="+Integer.toHexString(actual)+" expected="+Integer.toHexString(expected));
    checks++;
  }
  static void put(Game g,boolean thumb,int width,int address,int value){
    int i=width==1?0:width==2?1:2,key=thumb?${thumb+1}+4*i:${arm}+8*i;
    g.CPSR=0x1f|(thumb?32:0);g.R[15]=key&~1;g.R[14]=${reset};g.R[0]=value;g.R[1]=address;
    if(Program.run(g,key)==0)throw new AssertionError("store not emitted");
    eq(g.R[15],${reset},"guest returned to ARM");
  }
  static int lane(int i){return (19+43*i)&255;}
  static void memory(Game g,int dest,int mirror,int src,int size){
    for(int off=-2;off<size+2;off++){
      int expected=src>=0&&off>=0&&off<size?lane(src+off):0xa5;
      eq(g.rb(dest+off),expected,"physical video lane");
      eq(g.rb(mirror+off),expected,"mirrored video lane");
    }
  }
  static void scenario(boolean thumb,int channel,int width,boolean palette,boolean repeat,boolean irq,int setup,boolean active,boolean vblank){
    Game g=new Game(new byte[0]);
    int dst=(palette?0x05000000:0x06000000)+16,
        mirror=dst+(palette?0x400:0x20000),base=0x040000b0+12*channel,
        first=16,beats=3,bytes=width*beats,mask=1<<(8+channel);
    for(int i=0;i<64;i++)g.wb(SRC+i,lane(i));
    for(int i=-2;i<bytes+2;i+=2)g.wh(dst+i,0xa5a5);
    put(g,thumb,4,base,SRC+first+width-1);
    put(g,thumb,4,base+4,mirror+1);
    int control=(vblank?0x1000:0x2000)|0x60|(repeat?0x200:0)|(width==4?0x400:0)|(irq?0x4000:0)|(active?0x8000:0);
    if(setup==0)put(g,thumb,4,base+8,(control<<16)|beats);
    else{
      put(g,thumb,2,base+8,beats);
      if(setup==1)put(g,thumb,2,base+10,control);
      else{
        put(g,thumb,1,base+10,control&255);
        memory(g,dst,mirror,-1,bytes);
        put(g,thumb,1,base+11,control>>>8);
      }
    }
    memory(g,dst,mirror,-1,bytes);
    eq(g.rh(IF),0,"not immediate");
    int[] phase={0}, preFirst={0};
    g.blockObserver=key->{
      int line=g.rh(LINE),status=g.rh(DISP);
      int hit=(status&(vblank?1:2))==0?-1:line;
      int firstLine=vblank?160:0;
      if(vblank&&phase[0]==0&&line==159&&preFirst[0]++==0){
        memory(g,dst,mirror,-1,bytes);
        eq(g.rh(IF),0,"no DMA on preceding HBlanks");
      }
      if(phase[0]==0&&hit==firstLine){
        memory(g,dst,mirror,active?first:-1,bytes);
        eq(g.rh(IF),active&&irq?mask:0,"first HBlank IRQ");
        eq(g.rh(base+10)&0x8000,active&&repeat?0x8000:0,"retire or repeat after line 0");
        g.wh(IF,mask);
        phase[0]=1;
      }
      if(phase[0]==1&&line==(vblank?0:1)&&hit<0){
        memory(g,dst,mirror,active?first:-1,bytes);
        eq(g.rh(IF),0,"IRQ acknowledged before line 1");
        phase[0]=2;
      }
      if(phase[0]==2&&hit==(vblank?160:1)){
        memory(g,dst,mirror,!active?-1:repeat?first+bytes:first,bytes);
        eq(g.rh(IF),active&&repeat&&irq?mask:0,"second HBlank IRQ");
        eq(g.rh(base+10)&0x8000,active&&repeat?0x8000:0,"after line 1");
        for(int i=0;i<64;i++)eq(g.rb(SRC+i),lane(i),"source intact");
        throw new TwoTransfers();
      }
    };
    try{
      g.stepLogicFrame(vblank?12000:3000);
      if(vblank){
        eq(g.frames(),1,"first full frame");
        g.stepLogicFrame(12000);
      }
      throw new AssertionError("observer missed second transfer window");
    }catch(TwoTransfers done){
      eq(phase[0],2,"ordered transfer phases");
      if(vblank)eq(preFirst[0]>0?1:0,1,"preceding visible line observed");
    }
    scenarios++;
  }
  static void roundTrip(boolean thumb,int ch,int width,boolean palette) throws Exception {
    int dest=(palette?0x05000000:0x06000000)+16,
        mirror=dest+(palette?0x400:0x20000),base=0x040000b0+12*ch,
        first=16,beats=3,bytes=width*beats,irq=1<<(8+ch);
    Game g=new Game(new byte[0]);
    for(int i=0;i<64;i++)g.wb(SRC+i,lane(i));
    for(int i=-2;i<bytes+2;i+=2)g.wh(dest+i,0xa5a5);
    put(g,thumb,4,base,SRC+first);
    put(g,thumb,4,base+4,mirror);
    put(g,thumb,2,base+8,beats);
    put(g,thumb,2,base+10,0xd260|(width==4?0x400:0));
    g.stepLogicFrame(12000);
    eq(g.frames(),1,"save at real frame boundary");
    memory(g,dest,mirror,first,bytes);
    eq(g.rh(IF),irq,"first DMA IRQ");
    g.wh(IF,irq);
    Path begin=Files.createTempFile("dma-f1-",".bin"),
         expected=Files.createTempFile("dma-f2-",".bin"),
         actual=Files.createTempFile("dma-resumed-",".bin");
    try{
      Headless.checkpointOutsideRaster(g,begin,true);
      g.stepLogicFrame(12000);
      memory(g,dest,mirror,first+bytes,bytes);
      eq(g.rh(IF),irq,"second DMA IRQ");
      Headless.checkpointOutsideRaster(g,expected,true);
      for(boolean same:new boolean[]{true,false}){
        Game resumed=same?g:new Game(new byte[0]);
        Headless.checkpointOutsideRaster(resumed,begin,false);
        eq(resumed.frames(),1,"restored frame");
        eq(resumed.rh(IF),0,"restored acknowledgment");
        memory(resumed,dest,mirror,first,bytes);
        resumed.stepLogicFrame(12000);
        eq(resumed.frames(),2,"resumed frame");
        eq(resumed.rh(IF),irq,"resumed DMA IRQ");
        memory(resumed,dest,mirror,first+bytes,bytes);
        Headless.checkpointOutsideRaster(resumed,actual,true);
        eq(Arrays.equals(Files.readAllBytes(actual),Files.readAllBytes(expected))?1:0,1,
            "complete F2 checkpoint equals continuous run");
      }
    }finally{Files.deleteIfExists(begin);Files.deleteIfExists(expected);Files.deleteIfExists(actual);}
    scenarios++;
  }
  public static void main(String[] args) throws Exception {
    if(!Program.NO_CARTRIDGE)throw new AssertionError("detached run required");
    if(args.length!=0&&args[0].equals("checkpoint")){
      for(boolean thumb:new boolean[]{false,true})for(int ch=0;ch<4;ch++)
        for(int width:new int[]{2,4})for(boolean palette:new boolean[]{false,true})roundTrip(thumb,ch,width,palette);
      System.out.println("Detached VBlank DMA checkpoint: "+scenarios+" scenarios, "+checks+" checks");
      return;
    }
    boolean vblank=args.length!=0;
    for(boolean thumb:new boolean[]{false,true})for(int ch=0;ch<4;ch++)for(int width:new int[]{2,4})
      for(boolean palette:new boolean[]{false,true})for(boolean repeat:new boolean[]{false,true})
        for(int setup=0;setup<3;setup++)scenario(thumb,ch,width,palette,repeat,(setup&1)==0,setup,true,vblank);
    for(boolean thumb:new boolean[]{false,true})for(int ch=0;ch<4;ch++)scenario(thumb,ch,4,true,true,true,2,false,vblank);
    System.out.println("Detached "+(vblank?"VBlank":"HBlank")+" video DMA: "+scenarios+" scenarios, "+checks+" checks");
  }
}
`);
    run(["-Xmx260m","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
        "-d",cls,...files(gen),...files(path.join(root,"java/src/com/gba2apk/game")),path.join(root,"java/tests/Headless.java"),source]);
    const args=["-Xmx128m","-cp",cls,"com.gba2apk.game.HBlankVideoDmaProbe"];
    console.log(run(args));
    console.log(run([...args,"vblank"]));
    console.log(run([...args,"checkpoint"]));
}finally{fs.rmSync(temp,{recursive:true,force:true});}
