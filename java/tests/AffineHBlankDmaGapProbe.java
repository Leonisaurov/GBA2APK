package com.gba2apk.game;

import java.lang.reflect.Method;

/** Diagnostic, not a hardware oracle or an assertion about rendered pixels. */
public final class AffineHBlankDmaGapProbe {
    private static final int IO=0x04000000,SRC=0x03000200,RAM=0x03001000,BG2X=IO+0x28;
    private static final int H=1006,LINE=1232,DMA0=IO+0xba;
    private static Method advance,reference;

    private static void run(Game g,int n)throws Exception{advance.invoke(g,n);}
    private static int affine(Game g)throws Exception{return (Integer)reference.invoke(g,0x28);}
    private static void eq(int expected,int actual,String context){
        if(expected!=actual)throw new AssertionError(context+": expected "+expected+", got "+actual);
    }

    private static void setup(Game g,int dst,int count){
        for(int j=0;j<count;j++)g.wh(SRC+2*j,(j+1)<<8);
        g.ww(BG2X,0x00780000); // Nonzero high lane also tests 16-bit addressing.
        g.wh(IO+4,0x10); // HBlank IRQ for a common clock marker.
        g.ww(DMA0-10,SRC);g.ww(DMA0-6,dst);g.ww(DMA0-2,0xe0400000|count);
    }

    public static void main(String[] args)throws Exception{
        advance=Game.class.getDeclaredMethod("advance",int.class);
        reference=Game.class.getDeclaredMethod("affineReference",int.class);
        advance.setAccessible(true);reference.setAccessible(true);
        for(int count:new int[]{4,240}){
            Game affine=new Game(new byte[0]), ram=new Game(new byte[0]);
            affine.enableExperimentalTimedVideoDma();ram.enableExperimentalTimedVideoDma();
            setup(affine,BG2X,count);setup(ram,RAM,count);
            run(affine,H-1);run(ram,H-1);
            eq(0x00780000,affine(affine),"BG2X unchanged before trigger");
            eq(0,ram.ldrh(RAM),"RAM unchanged before trigger");
            run(affine,1);run(ram,1);
            eq(0x00780000|(count<<8),affine(affine),"BG2X legacy fallback batched at trigger");
            eq(0,ram.ldrh(RAM),"timed RAM control pending");
            eq(2|0x100,affine.ldrh(IO+0x202),"legacy completion IRQ at trigger");
            eq(2,ram.ldrh(IO+0x202),"RAM HBlank IRQ without completion");
            eq(0,affine.ldrh(DMA0)&0x8000,"legacy already disabled");
            eq(0x8000,ram.ldrh(DMA0)&0x8000,"timed RAM still enabled");
            run(affine,5);run(ram,5);
            eq(0x100,ram.ldrh(RAM),"timed first beat writes");
            run(ram,LINE-H-5);run(affine,LINE-H-5);
            eq(Math.min(count,111)<<8,ram.ldrh(RAM),"timed RAM beat count by next line");
            eq(0x00780000|(count<<8),affine(affine),"legacy final BG2X still visible next line");
            if(count==240)eq(0x8000,ram.ldrh(DMA0)&0x8000,"long timed RAM DMA crosses next line");
            System.out.println(count+" halfwords: at HBlank "+H+" the affine destination finished, RAM pending; "+
                "at next line "+LINE+" RAM stored "+(ram.ldrh(RAM)>>>8)+" halfwords.");
        }
        System.out.println("GAP confirmed: HBlank MMIO DMA ports still batch beats; timed RAM control separates them. No pixel or hardware equivalence.");
    }
}
