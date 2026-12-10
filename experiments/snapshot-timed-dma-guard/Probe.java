package com.gba2apk.game;

import java.io.IOException;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.Arrays;

public final class Probe {
    private static final int SRC=0x03001000,DST=0x03002000,IF=0x04000202,DMA2=0x040000c8;
    private static final String REFUSAL="Punto de control con DMA temporizado experimental no admitido";

    private static void check(boolean ok,String message){
        if(!ok)throw new AssertionError(message);
    }
    private static void refused(Game g,Path path,boolean write)throws Exception{
        try{
            Headless.checkpointWithoutTimedDma(g,path,write);
            throw new AssertionError("expected explicit timed DMA refusal");
        }catch(IOException expected){
            check(REFUSAL.equals(expected.getMessage()),"not the preflight refusal: "+expected);
        }
    }
    private static void phase(Path dir,Path path,byte[] expected,int suffix)throws Exception{
        Game g=new Game(new byte[0]);
        g.enableExperimentalTimedRamDma();
        g.wh(SRC,0x3456);g.wh(DST,0xbadc);
        Method advance=Game.class.getDeclaredMethod("advance",int.class);
        advance.setAccessible(true);
        Field scheduler=Game.class.getDeclaredField("timedRamDma");
        scheduler.setAccessible(true);
        TimedDma dma=(TimedDma)scheduler.get(g);
        if(suffix>=0){
            g.ww(DMA2,SRC);g.ww(DMA2+4,DST);g.ww(DMA2+8,0xe0000001);
            advance.invoke(g,1006+suffix);
            check(dma.queued(2),"must still have a queued DMA");
            check(dma.busBusy()==(suffix>0),"lead vs in-flight after read");
        }else check(!dma.queued(2)&&!dma.busBusy(),"idle enabled control");
        long clock=dma.now(),deadline=dma.nextDeadline();
        int iflag=g.rh(IF),ctrl=g.rh(DMA2+10),src=g.dmaSrc[2],dst=g.dmaDst[2];
        Path absent=dir.resolve("must-not-appear");
        refused(g,absent,true);
        refused(g,path,true);
        refused(g,absent,false);
        refused(g,path,false);
        check(!Files.exists(absent)&&Arrays.equals(expected,Files.readAllBytes(path)),"files preserved");
        try(java.util.stream.Stream<Path> files=Files.list(dir)){
            check(files.noneMatch(p->p.getFileName().toString().endsWith(".pending")),"no pending file");
        }
        check(scheduler.get(g)==dma&&dma.now()==clock&&dma.nextDeadline()==deadline&&
            g.dmaSrc[2]==src&&g.dmaDst[2]==dst&&g.rh(DMA2+10)==ctrl&&g.rh(IF)==iflag&&g.rh(DST)==0xbadc,
            "no controller, memory, IF or clock mutation");
        if(suffix>=0){
            // At suffix 4 the value was read and is pending write. A source
            // change after the refusal must not change that in-flight value.
            g.wh(SRC,0x789a);
            advance.invoke(g,12);
            check(!dma.queued(2)&&g.rh(DST)==(suffix==0?0x789a:0x3456)&&(g.rh(IF)&0x400)!=0,
                "original pending transfer continues exactly once");
        }
    }
    public static void main(String[] args)throws Exception{
        Path dir=Paths.get(args[0]),path=dir.resolve("checkpoint");
        Game g=new Game(new byte[0]);g.wh(DST,0x1234);
        Headless.checkpointWithoutTimedDma(g,path,true);
        byte[] expected=Files.readAllBytes(path);
        Path legacy=dir.resolve("legacy");
        Headless.checkpoint(g,legacy,true);
        check(Arrays.equals(expected,Files.readAllBytes(legacy)),"baseline bytes unchanged");
        g.wh(DST,0xbadc);
        Headless.checkpointWithoutTimedDma(g,path,false);
        check(g.rh(DST)==0x1234,"baseline restores");
        phase(dir,path,expected,-1);
        phase(dir,path,expected,0);
        phase(dir,path,expected,4);
        System.out.println("PASS baseline byte parity+restore; timed DMA idle, activation pending, and read-pending-write reject save/restore without mutation");
    }
}
