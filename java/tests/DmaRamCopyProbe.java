package com.gba2apk.game;

public final class DmaRamCopyProbe {
    private static void closed(Game g,int dest,int size){
        try{g.requireStartupCode(dest,size);throw new AssertionError("unprepared DMA bank accepted");}
        catch(IllegalStateException e){if(!e.getMessage().contains("todavía no preparada"))throw e;}
    }
    public static void main(String[] a){
        Game g=new Game(new byte[0]);
        int dest=Integer.parseInt(a[0]),marker=Integer.parseInt(a[1]),size=Integer.parseInt(a[2]),count=Integer.parseInt(a[3]);
        g.keys(0);g.stepFrame(700000);
        if(g.R[7]==marker)throw new AssertionError("DMA bank ran before input");
        closed(g,dest,size);
        int control=(count==8?0x84000000:0x80000000)|count;
        int[] empty={},spans={0,size};
        if(g.writeProvenDmaRamBank(0x040000dc,control,0x08000a00,dest,control,spans,empty,empty))
            throw new AssertionError("DMA bank installed without the corresponding DMA source and destination");
        closed(g,dest,size);
        g.keys(1);g.stepFrame(700000);
        if(g.R[7]!=marker||!Program.NO_CARTRIDGE)throw new AssertionError("detached DMA bank did not execute");
        if(g.rh(0x040000dc)!=count||(g.rh(0x040000de)&0x8000)!=0)throw new AssertionError("wrong DMA3 completion");
        g.requireStartupCode(dest,size);
        int mirror=(dest>>>24)==2?0x40000:0x8000;
        g.wh(dest+mirror,0);closed(g,dest,size);
        System.out.println("PASS detached DMA3 after input installs and executes a known RAM bank; mirror writes invalidate it");
    }
}
