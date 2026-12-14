"use strict";
// Independent tiny guest stores; expected latch cases match the first
// three checks of nba-emu/hw-test @3932a0e54dbb5d94b84798d2d5e462e080b95599
// dma/latch/source/main.c. CPU-prefetch open bus is intentionally excluded.
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-dma-latch-"));
function run(bin,args){
    const r=spawnSync(bin,args,{cwd:tmp,encoding:"utf8",timeout:90000,maxBuffer:4*1024*1024});
    if(r.error||r.status!==0)throw Error([r.error,r.status,r.stdout,r.stderr].join("\n"));
    return r.stdout;
}
try{
    const jav=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
    const cart=path.join(tmp,"dma.gba"),profile=path.join(tmp,"profile.json"),
        gen=path.join(tmp,"gen"),classes=path.join(tmp,"classes"),probe=path.join(tmp,"DmaSourceLatch.java");
    const b=Buffer.alloc(0x800);
    b.writeUInt32LE(0xea00002e,0);b[0xb2]=0x96;b.writeUInt32LE(0xeafffffe,0xc0);
    // ARM STR r2,[r3]; Thumb STR r5,[r6] and STRH r5,[r6].
    b.writeUInt32LE(0xe5832000,0x12c);b.writeUInt32LE(0xe12fff1e,0x130);
    b.writeUInt16LE(0x6035,0x382);b.writeUInt16LE(0x4770,0x384);
    b.writeUInt16LE(0x8035,0x4a0);b.writeUInt16LE(0x4770,0x4a2);
    fs.writeFileSync(cart,b);fs.writeFileSync(profile,JSON.stringify({seeds:[0x0800012c,0x08000383,0x080004a1],relocations:[]}));
    run(process.execPath,[path.join(root,"tools/recompiler.js"),cart,"128","--java-dir",gen,"--profile",profile,"--no-cartridge"]);
    fs.unlinkSync(cart);
    fs.writeFileSync(probe,`
package com.gba2apk.game;
import java.io.*;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.Arrays;
final class DmaSourceLatch {
    static final StringBuilder mismatches=new StringBuilder();
    static void eq(int actual,int expected,String label){
        if(actual!=expected)mismatches.append(label).append(" actual=0x").append(Integer.toHexString(actual)).
            append(" expected=0x").append(Integer.toHexString(expected)).append((char)10);
    }
    static void put(Game g,boolean thumb,boolean half,int address,int data){
        int key=thumb?(half?0x080004a1:0x08000383):0x0800012c;
        g.CPSR=thumb?0x3f:0x1f;g.R[15]=key&~1;g.R[14]=0x080000c0;
        g.R[thumb?5:2]=data;g.R[thumb?6:3]=address;
        if(Program.run(g,key)==0)throw new AssertionError("guest DMA-register write not emitted");
        eq(g.R[15],0x080000c0,"guest return");
    }
    static void copy(Game g,boolean thumb,int channel,int src,int dst,boolean width32){
        int reg=0x040000b0+12*channel, ctrl=0x8000|(width32?0x0400:0);
        if((g.rh(reg+10)&0x8000)!=0)
            put(g,thumb,thumb,reg+(thumb?10:8),0); // recover the deliberate rejected transfer
        put(g,thumb,false,reg,src);put(g,thumb,false,reg+4,dst);
        if(thumb){
            put(g,true,true,reg+8,1);
            put(g,true,true,reg+10,ctrl);
        }else put(g,false,false,reg+8,(ctrl<<16)|1);
        eq(g.rh(reg+10),ctrl&0x7fff,"immediate DMA retired");
    }
    static void fixture(boolean thumb,int src,int dst){
        String kind=thumb?"Thumb":"ARM";Game g=new Game(new byte[0]);
        g.ww(src,0xdeadc0de);g.ww(src+4,0xfffe1234);
        g.ww(dst-4,0x97b4c63d);g.ww(dst+4,0x89abcdef);g.ww(dst+8,0x29a45ef7);
        copy(g,thumb,1,src,dst,true);eq(g.rw(dst),0xdeadc0de,kind+" word prime");
        // Baseline assertions use independent fresh primes and do not rely
        // on whether an invalid-source transfer advances another latch.
        copy(g,thumb,1,0,dst+4,false);
        eq(g.rw(dst+4),0x89abc0de,kind+" DMA LATCH 0 / low destination lane");
        copy(g,thumb,1,src,dst,true);
        copy(g,thumb,1,0,dst+6,false);
        eq(g.rw(dst+4),0xdeadc0de,kind+" DMA LATCH 1 / high destination lane");
        copy(g,thumb,2,src+4,dst,false);
        eq(g.rw(dst),0xdead1234,kind+" halfword prime preserves neighbor");
        copy(g,thumb,1,src,dst,true);
        copy(g,thumb,2,0,dst+6,false);
        eq(g.rw(dst+4),0x1234c0de,kind+" DMA LATCH 2 / halfword duplication and channel separation");
        eq(g.rw(dst-4),0x97b4c63d,kind+" previous destination word unchanged");
        eq(g.rw(dst+8),0x29a45ef7,kind+" next destination word unchanged");
        eq(g.rw(src),0xdeadc0de,kind+" source word unchanged");
        eq(g.rw(src+4),0xfffe1234,kind+" source neighbor unchanged");
    }
    // Construct authentic legacy record bytes, not a v4 file renamed v3.
    // Encode the previous schema change independently by byte pattern, leaving
    // every other record and the ROM identity exactly as written by Headless.
    static byte[] record(String field,String type,int[] words)throws Exception{
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        try(DataOutputStream d=new DataOutputStream(out)){
            d.writeUTF(field);d.writeUTF(type);
            if(type.equals("[I")){d.writeBoolean(true);d.writeInt(words.length);}
            for(int w:words)d.writeInt(w);
        }
        return out.toByteArray();
    }
    static byte[] removeExactlyOnce(byte[] src,byte[] record)throws Exception{
        int found=-1;
        outer: for(int i=0;i<=src.length-record.length;i++){
            for(int j=0;j<record.length;j++)if(src[i+j]!=record[j])continue outer;
            if(found>=0)throw new AssertionError("duplicate checkpoint record");
            found=i;
        }
        if(found<0)throw new AssertionError("missing checkpoint record");
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        out.write(src,0,found);out.write(src,found+record.length,src.length-found-record.length);
        return out.toByteArray();
    }
    static void writeSigned(Path p,byte[] payload)throws Exception{
        try(OutputStream out=Files.newOutputStream(p)){
            out.write(payload);out.write(MessageDigest.getInstance("SHA-256").digest(payload));
        }
    }
    static void checkpointProbe()throws Exception{
        final int src=0x030000a0,dst=0x030005a0;
        Path current=Paths.get("actual.state"),legacy=Paths.get("prior.state"),bad=Paths.get("bad.state"),
            v4=Paths.get("v4.state");
        Game original=new Game(new byte[0]);original.ww(src,0xdeadc0de);original.ww(src+4,0xfffe1234);
        original.ww(dst+4,0x89abcdef);copy(original,false,1,src,dst,true);copy(original,false,2,src+4,dst,false);
        Headless.checkpoint(original,current,true);
        byte[] file=Files.readAllBytes(current),payload=Arrays.copyOf(file,file.length-32);
        DataInputStream in=new DataInputStream(new ByteArrayInputStream(payload));String version=in.readUTF();
        if(!version.equals("GBA2APK test snapshot 5")||!in.readUTF().equals(Program.ROM_SHA256))
            throw new AssertionError("unexpected snapshot schema identity");
        byte[] latch=record("dmaReadLatch","[I",new int[]{0,0xdeadc0de,0x12341234,0});
        byte[] mask=record("dmaReadLatchKnown","int",new int[]{15});
        byte[] dad=record("dmaProgrammedDst","[I",new int[]{0,dst,dst});
        byte[] previous=removeExactlyOnce(payload,dad);
        previous[2+version.length()-1]='4';writeSigned(v4,previous);
        // First authenticate a wrong-layout snapshot missing only one field.
        byte[] incomplete=removeExactlyOnce(payload,latch);writeSigned(bad,incomplete);
        Game fresh=new Game(new byte[0]);fresh.ww(src,0xa5427609);copy(fresh,true,1,src,dst,true);
        try{Headless.checkpoint(fresh,bad,false);throw new AssertionError("authenticated incomplete v5 was consumed");}
        catch(IOException expected){if(!expected.getMessage().contains("Cambió el estado"))throw expected;}
        copy(fresh,true,1,0,dst+4,false);
        eq(fresh.rh(dst+4),0x7609,"rejected v5 retained active latch");
        // The successful v5 restore must replace the other instance's latch,
        // and must preserve independently primed channels after restoration.
        Headless.checkpoint(fresh,current,false);
        copy(fresh,true,1,0,dst+6,false);copy(fresh,true,2,0,dst+4,false);
        eq(fresh.rw(dst+4),0xdead1234,"v5 restores distinct channel latches");
        Headless.checkpoint(fresh,v4,false);
        eq(fresh.dmaProgrammedDst[1],dst,"v4 reconstructs an admissible DAD");
        eq(fresh.dmaProgrammedDst[2],dst,"v4 reconstructs the other channel");
        byte[] old=removeExactlyOnce(removeExactlyOnce(incomplete,mask),dad);
        old[2+version.length()-1]='3';writeSigned(legacy,old);
        Headless.checkpoint(fresh,legacy,false);
        eq(fresh.rw(dst+4),0x89abcdef,"valid legacy v3 consumed and restored historical RAM");
        try{copy(fresh,true,1,0,dst+4,false);throw new AssertionError("v3 invented a prior latch");}
        catch(IllegalStateException expected){if(!expected.getMessage().contains("valor previo DMA no disponible"))throw expected;}
        eq(fresh.rw(dst+4),0x89abcdef,"unknown v3 latch did not write destination");
        copy(fresh,true,1,src,dst,true);
        copy(fresh,true,1,0,dst+6,false);
        eq(fresh.rw(dst+4),0xdeadcdef,"valid source after v3 reestablished one channel");
        try{copy(fresh,true,2,0,dst+4,false);throw new AssertionError("v3 restored unprimed other channel");}
        catch(IllegalStateException expected){if(!expected.getMessage().contains("valor previo DMA no disponible"))throw expected;}
        eq(fresh.rw(dst+4),0xdeadcdef,"other legacy channel remains unknown");

        // New snapshots preserve programmed DAD even when a rejected
        // halfword is retained in the CPU-side register shadow.
        original.wh(0x040000c2,0x0a00);
        Headless.checkpoint(original,current,true);
        Headless.checkpoint(fresh,current,false);
        eq(fresh.dmaProgrammedDst[1],dst,"v5 restores the admitted target despite an invalid shadow");
        eq(fresh.rh(0x040000c2),0x0a00,"v5 restores partial-write shadow too");
        file=Files.readAllBytes(current);
        byte[] ambiguous=removeExactlyOnce(Arrays.copyOf(file,file.length-32),dad);
        ambiguous[2+version.length()-1]='4';writeSigned(v4,ambiguous);
        fresh.ww(dst+4,0x19583593);
        try{Headless.checkpoint(fresh,v4,false);throw new AssertionError("incompatible v4 recovered unknown DAD");}
        catch(IOException expected){if(!expected.getMessage().contains("DMA antiguo ambiguo"))throw expected;}
        eq(fresh.rw(dst+4),0x19583593,"ambiguous v4 did not alter guest state");
    }
    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        fixture(false,0x03000080,0x03000290);
        fixture(true,0x02000140,0x020003a0);
        if(mismatches.length()==0)checkpointProbe();
        if(mismatches.length()!=0)throw new AssertionError(mismatches.toString());
        System.out.println("PASS detached guest DMA source latch: ARM and Thumb, low/high lane, duplication, channel separation, complete v5 and legacy v4/v3 validation");
    }
}
`);
    const javaFiles=p=>fs.readdirSync(p).filter(f=>f.endsWith(".java")).map(f=>path.join(p,f));
    run(jav,["-Xmx300m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...javaFiles(gen),...javaFiles(path.join(root,"java/src/com/gba2apk/game")),path.join(root,"java/tests/Headless.java"),probe]);
    process.stdout.write(run(jav,["-Xmx96m","-cp",classes,"com.gba2apk.game.DmaSourceLatch"]));
}finally{fs.rmSync(tmp,{force:true,recursive:true});}
