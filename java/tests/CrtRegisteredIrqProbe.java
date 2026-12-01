package com.gba2apk.game;

public final class CrtRegisteredIrqProbe {
    public static void main(String[] a){
        int table=Integer.parseInt(a[0]),arm=Integer.parseInt(a[1]),thumb=Integer.parseInt(a[2]);
        Game g=new Game(new byte[0]);g.stepFrame(700000);
        if(g.rw(table)!=arm||g.rw(table+4)!=2||g.rw(table+8)!=thumb||g.rw(table+12)!=1)
            throw new AssertionError("guest registration did not populate both callback rows");
        int dst=Integer.parseInt(a[3]),prefix=Integer.parseInt(a[4]),variant=Integer.parseInt(a[5]);
        for(int i=0;i<prefix/2;i++)
            if(g.rh(dst+i*2)!=((i+variant)%3==0?0:65535))throw new AssertionError("inexact DMA data word "+i);
        g.wh(0x04000200,3);g.wh(0x04000208,1);g.wh(0x04000004,0x18);
        // The translated handler temporarily runs each callback in System
        // mode. A main thread in VBlankIntrWait must not suspend that handler.
        g.swi((g.CPSR&Game.CPSR_T)!=0?5:0x50000,g.pc());g.stepFrame(700000);
        if((prefix==0?g.rw(0x02000030)<150:g.rw(0x040000b0)!=dst||g.rw(0x040000b4)!=0x04000002)||
            g.rw(0x02000034)!=1)throw new AssertionError("guest IRQ counter A="+g.rw(0x02000030)+" B="+g.rw(0x02000034)+" PC="+Integer.toHexString(g.pc()));
        g.ww(table,0x08000100);
        try{g.stepFrame(700000);throw new AssertionError("unproved changed callback was run");}
        catch(IllegalStateException e){if(!e.getMessage().contains("destino de llamada RAM no comprobado"))throw e;}
        System.out.println("PASS guest IRQ table dispatches ARM and Thumb and rejects an unproved live pointer");
    }
}
