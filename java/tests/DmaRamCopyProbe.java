package com.gba2apk.game;

import java.nio.file.Path;
import java.nio.file.Paths;

public final class DmaRamCopyProbe {
    private static void execute(Game g,int marker,int count){
        g.keys(1);g.stepFrame(700000);
        if(g.R[7]!=marker||!Program.NO_CARTRIDGE)throw new AssertionError("detached DMA bank did not execute");
        if(g.dmaCountLatch(3)!=count||g.rh(0x040000dc)!=0||(g.rh(0x040000de)&0x8000)!=0)throw new AssertionError("wrong DMA3 completion");
    }
    private static void closed(Game g,int dest,int size){
        try{g.requireStartupCode(dest,size);throw new AssertionError("unprepared DMA bank accepted");}
        catch(IllegalStateException e){if(!e.getMessage().contains("todavía no preparada"))throw e;}
    }
    public static void main(String[] a)throws Exception{
        Game g=new Game(new byte[0]);
        int dest=Integer.parseInt(a[0]),marker=Integer.parseInt(a[1]),size=Integer.parseInt(a[2]),count=Integer.parseInt(a[3]);
        Path before=a.length==6?Paths.get(a[4]+"-before"):null,after=a.length==6?Paths.get(a[4]+"-after"):null;
        if(a.length==6&&a[5].equals("resume")){
            Headless.checkpoint(g,before,false);
            if(g.frames()!=1)throw new AssertionError("wrong frame before the transfer");
            closed(g,dest,size);
            execute(g,marker,count);
            Game restored=new Game(new byte[0]);
            Headless.checkpoint(restored,after,false);
            if(restored.frames()!=2)throw new AssertionError("wrong frame after the transfer");
            restored.requireStartupCode(dest,size);
            // DMA must not happen again: the game continues with no key and
            // enters the already installed bank to regenerate this marker.
            restored.R[7]=0;restored.keys(0);restored.stepFrame(700000);
            if(restored.R[7]!=marker)throw new AssertionError("restored code did not rerun without DMA");
            System.out.println("PASS independent JVM restores both exact frames and preserves the DMA bank lifetime");
            return;
        }
        g.keys(0);g.stepFrame(700000);
        if(g.R[7]==marker)throw new AssertionError("DMA bank ran before input");
        closed(g,dest,size);
        int control=(count==8?0x84000000:0x80000000)|count;
        int[] empty={},spans={0,size};
        if(g.writeProvenDmaRamBank(0x040000dc,control,0x08000a00,dest,control,spans,empty,empty))
            throw new AssertionError("DMA bank installed without the corresponding DMA source and destination");
        closed(g,dest,size);
        if(before!=null)Headless.checkpoint(g,before,true);
        execute(g,marker,count);
        g.requireStartupCode(dest,size);
        if(after!=null)Headless.checkpoint(g,after,true);
        int mirror=(dest>>>24)==2?0x40000:0x8000;
        g.wh(dest+mirror,0);closed(g,dest,size);
        if(a.length==5&&a[4].equals("reinstall")){
            g.R[7]=0;g.keys(2);g.stepFrame(700000);g.requireStartupCode(dest,size);
            if(g.R[7]!=marker)throw new AssertionError("a different copy site did not reinstall identical code");
            System.out.println("PASS the same bank is reinstalled from a distinct CpuSet site after DMA and invalidation");
        }
        System.out.println("PASS detached DMA3 after input installs and executes a known RAM bank; mirror writes invalidate it");
    }
}
