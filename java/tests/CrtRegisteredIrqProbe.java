package com.gba2apk.game;

public final class CrtRegisteredIrqProbe {
    public static void main(String[] a){
        int table=Integer.parseInt(a[0]),arm=Integer.parseInt(a[1]),thumb=Integer.parseInt(a[2]);
        Game g=new Game(new byte[0]);g.stepFrame(700000);
        if(g.rw(table)!=arm||g.rw(table+4)!=2||g.rw(table+8)!=thumb||g.rw(table+12)!=1)
            throw new AssertionError("guest registration did not populate both callback rows");
        g.wh(0x04000200,3);g.wh(0x04000208,1);g.wh(0x04000004,0x18);
        g.stepFrame(700000);
        if(g.rw(0x02000030)<150||g.rw(0x02000034)!=1)
            throw new AssertionError("guest IRQ did not dispatch both callbacks");
        g.ww(table,0x08000100);
        try{g.stepFrame(700000);throw new AssertionError("unproved changed callback was run");}
        catch(IllegalStateException e){if(!e.getMessage().contains("destino de llamada RAM no comprobado"))throw e;}
        System.out.println("PASS guest IRQ table dispatches ARM and Thumb and rejects an unproved live pointer");
    }
}
