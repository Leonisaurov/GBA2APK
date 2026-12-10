"use strict";
// Check the opt-in diagnostic checkpoint boundary around typed WRAM
// and experimental DMA. It supports ordinary snapshots but deliberately
// refuses the experimental scheduler in both directions, even when idle.
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const {proveArmStartupBanks}=require("../crt-resource-audit");
const root=path.resolve(__dirname,"../..");
function fixture(thumb,ewram){
    const rom=Buffer.alloc(0x400), w=(p,v)=>rom.writeUInt32LE(v>>>0,p),h=(p,v)=>rom.writeUInt16LE(v,p);
    const dest=(ewram?0x020002c0:0x03000640),mirror=dest+(ewram?0x80000:0x18000);
    const pool=0x198,donor=0x340,entry=dest|Number(thumb),bytes=thumb?4:8;
    // Single ARM startup writes exact SAD/DAD/CNT; execution crosses through BX.
    const l=(p,r,a)=>w(p,0xe59f0000|(r<<12)|(a-p-8));
    w(0,0xea000036); // ARM entry at e0
    for(const [p,r,k] of [[0xe0,3,0],[0xe4,0,1],[0xe8,1,2],[0xec,2,3],[0xf4,5,4],[0x100,6,5]])l(p,r,pool+4*k);
    w(0xf0,0xe8a30007);w(0xf8,0xe1a0e00f);w(0xfc,0xe12fff15);
    w(0x104,0xe5860000);w(0x108,0xeafffffe);
    [0x040000d4,0x08000000+donor,mirror,(ewram?0x84000000:0x80000000)|bytes/(ewram?4:2),entry,0x020000d0]
        .forEach((v,i)=>w(pool+4*i,v));
    if(thumb){h(donor,0x202a);h(donor+2,0x4770);}
    else{w(donor,0xe3a0002a);w(donor+4,0xe12fff1e);}
    return {rom,dest,mirror,entry,bytes};
}
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-wram-timed-checkpoint-"));
try{
    for(const thumb of [false,true])for(const ewram of [false,true]){
        const {rom,dest,mirror,entry,bytes}=fixture(thumb,ewram);
        const plans=proveArmStartupBanks(rom);
        assert.equal(plans.length,1);
        assert.deepEqual(plans[0].entryPoints,[entry]);
        assert.equal(plans[0].dmaDest,mirror);
        const out=path.join(dir,(thumb?"thumb":"arm")+(ewram?"-ewram32":"-iwram16"));fs.mkdirSync(out);
        run(out,rom,dest,mirror,entry,bytes,thumb);
    }
}finally{fs.rmSync(dir,{recursive:true,force:true});}

function run(out,rom,dest,mirror,entry,bytes,thumb){
    const generated=path.join(out,"generated"),classes=path.join(out,"classes"),
        cart=path.join(out,"fixture.gba"),driver=path.join(out,"TimedCheckpoint.java");
    fs.mkdirSync(generated);fs.mkdirSync(classes);fs.writeFileSync(cart,rom);
    execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),cart,"1000","--java-dir",generated,
        "--profile",path.join(root,"tools/profile-empty.json"),"--no-cartridge","--typed-crt"],{cwd:out,stdio:"pipe"});
    fs.unlinkSync(cart);
    const headless=path.join(root,"java/tests/Headless.java");
    fs.writeFileSync(driver,`
package com.gba2apk.game;
import java.io.IOException;
import java.nio.file.*;
import java.util.Arrays;
final class TimedCheckpoint {
    static final int DEST=${dest}, MIRROR=${mirror}, ENTRY=${entry}, BYTES=${bytes}, W=${thumb?2:4};
    static final int THUMB=${thumb?32:0};
    static Game boot(){
        Game g=new Game(new byte[0]);g.stepFrame(700000);
        if(!Program.NO_CARTRIDGE||g.rw(0x020000d0)!=42||g.rw(0x040000d8)!=MIRROR)
            throw new AssertionError("stock translated guest did not install/call code through DMA3 alias");
        return g;
    }
    static void run(Game g,int pc,boolean valid){
        g.CPSR=0x1f|THUMB;g.R[0]=19;g.R[14]=0x080000e0;g.R[15]=pc&~1;
        try {if(Program.run(g,pc)==0)throw new AssertionError("missed compiled key");}
        catch(IllegalStateException e){
            if(valid||!e.getMessage().contains("todavía no preparada")||g.R[0]!=19||g.R[15]!=(pc&~1))
                throw e;
            return;
        }
        if(!valid||g.R[0]!=(pc==ENTRY?42:19)||g.R[15]!=(pc==ENTRY?DEST+W:0x080000e0))
            throw new AssertionError("stale dispatch or wrong register/continuation result");
    }
    static final int LINE=1232, FRAME=228*LINE, IF=0x04000202;
    static final int SRC=0x030001c0, CTRL=0x040000de, FIRST=0x1b42, SECOND=0xa786;
    static final int AT=DEST+W-2, ALIAS=MIRROR+W-2;
    static final boolean EWRAM=(DEST>>>24)==2;
    static java.lang.reflect.Method advance;
    static java.lang.reflect.Field scheduler;
    static final Path good=Paths.get("good.state"), changed=Paths.get("changed.state"),
        roundtrip=Paths.get("roundtrip.state"), absent=Paths.get("absent.state");
    static int refusals;
    static void check(boolean pass,String label){if(!pass)throw new AssertionError(label);}
    static void ticks(Game g,int delta)throws Exception{
        if(delta>0)advance.invoke(g,delta);
    }
    static void pair(Game g,boolean first,boolean second){
        run(g,ENTRY,first);run(g,ENTRY+W,second);
    }
    static long[] observed(Game g,TimedDma dma){
        return new long[]{g.frames(),g.cycle,g.CPSR,g.rh(IF),g.rh(CTRL),
            g.dmaSrc[3],g.dmaDst[3],dma.now(),dma.nextDeadline(),
            dma.queued(3)?1:0,dma.busBusy()?1:0};
    }
    static void reject(Game g,Path path,boolean write,String phase)throws Exception{
        try{
            Headless.checkpointWithoutTimedDma(g,path,write);
            throw new AssertionError("accepted checkpoint at "+phase);
        }catch(IOException e){
            check(e.getMessage()!=null&&e.getMessage().contains("DMA temporizado experimental no admitido"),
                "did not reach the timed guard at "+phase+": "+e);
        }
        refusals++;
    }
    static void guard(Game g,String phase,boolean first,boolean second,
                      boolean queued,boolean active)throws Exception{
        TimedDma dma=(TimedDma)scheduler.get(g);
        check(dma!=null&&dma.queued(3)==queued&&dma.busBusy()==active,"not the expected scheduler phase: "+phase);
        long[] before=observed(g,dma);
        int[] regs=g.R.clone();
        byte[] saved=Files.readAllBytes(changed);
        reject(g,changed,true,phase); // must not truncate an existing valid checkpoint
        reject(g,absent,true,phase);  // must not create a new file
        reject(g,changed,false,phase); // valid but deliberately incompatible Game state
        reject(g,absent,false,phase); // guard precedes path open, even for missing input
        check(Arrays.equals(saved,Files.readAllBytes(changed))&&!Files.exists(absent),"checkpoint file changed at "+phase);
        check(scheduler.get(g)==dma&&Arrays.equals(before,observed(g,dma))&&Arrays.equals(regs,g.R),
            "rejection changed live scheduler, MMIO or CPU state at "+phase);
        // Direct dispatch here probes guard validity; the CPU would wait for
        // the scheduler's bus in normal execution.
        pair(g,first,second);
    }
    static void ordinary()throws Exception{
        Game g=boot();
        Headless.checkpointWithoutTimedDma(g,good,true);
        g.wh(ALIAS,0x6953); // independently invalidate the first instruction
        Headless.checkpointWithoutTimedDma(g,changed,true);
        Game loaded=new Game(new byte[0]);
        Headless.checkpointWithoutTimedDma(loaded,changed,false);
        check(loaded.rh(AT)==0x6953&&loaded.rh(ALIAS)==0x6953,"restore lost edited data");
        Headless.checkpointWithoutTimedDma(loaded,roundtrip,true);
        check(Arrays.equals(Files.readAllBytes(changed),Files.readAllBytes(roundtrip)),"changed roundtrip");
        pair(loaded,false,true);
        Headless.checkpointWithoutTimedDma(loaded,good,false);
        Headless.checkpointWithoutTimedDma(loaded,roundtrip,true);
        check(Arrays.equals(Files.readAllBytes(good),Files.readAllBytes(roundtrip)),"prepared roundtrip");
        pair(loaded,true,true);
    }
    static void timed(boolean vblank)throws Exception{
        Game g=boot();
        g.enableExperimentalTimedRamDma();
        guard(g,"idle before arming",true,true,false,false);
        g.wh(IF,0x7fff);g.wh(SRC,FIRST);g.wh(SRC+2,SECOND);
        g.ww(CTRL-10,SRC);g.ww(CTRL-6,AT);g.ww(CTRL-2,2|(vblank?0xd000:0xe000)<<16);
        int phase=g.cycle%FRAME;
        int edge=vblank?(160*LINE-phase+FRAME)%FRAME:(1006-g.cycle%LINE+LINE)%LINE;
        check(edge>0,"fixture armed on trigger edge");
        ticks(g,edge-1);
        guard(g,"armed before trigger",true,true,false,false);
        ticks(g,1);
        guard(g,"trigger before DMA owns the bus",true,true,true,false);
        int beat=1+(EWRAM?3:1);
        ticks(g,3+beat);
        check(g.rh(ALIAS)==FIRST&&(g.rh(IF)&0x800)==0,"not first beat");
        guard(g,"one write, second pending",false,true,true,true);
        ticks(g,beat);
        check(g.rh(ALIAS+2)==SECOND&&(g.rh(IF)&0x800)==0,"not second beat");
        guard(g,"last write, completion pending",false,false,true,true);
        ticks(g,1);
        check((g.rh(IF)&0x800)!=0&&(g.rh(CTRL)&0x8000)==0,"not completed");
        guard(g,"idle after completion",false,false,false,false);
    }
    public static void main(String[] args)throws Exception{
        advance=Game.class.getDeclaredMethod("advance",int.class);advance.setAccessible(true);
        scheduler=Game.class.getDeclaredField("timedRamDma");scheduler.setAccessible(true);
        ordinary();timed(false);timed(true);
        check(refusals==48,"missing directional/file refusal");
        System.out.println("PASS "+refusals+" non-destructive timed checkpoint refusals and ordinary prepared/edited roundtrips");
    }
}
`);
    const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
    execFileSync("java",["-Xmx380m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...sources(generated),...sources(path.join(root,"java/src/com/gba2apk/game")),driver,headless],{stdio:"inherit"});
    execFileSync("java",["-Xmx96m","-cp",classes,"com.gba2apk.game.TimedCheckpoint"],{cwd:out,stdio:"inherit"});
}
