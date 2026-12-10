package com.gba2apk.game;

public final class NullableCrtSlotProbe {
    public static void main(String[] args){
        final int base=Integer.parseInt(args[0]),slot=Integer.parseInt(args[1]),tag=Integer.parseInt(args[2]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("requires detached translation");
        Game g=new Game(new byte[0]);
        final int stale=0x12345678,changed=0x02000020;
        g.ww(base+slot,stale);
        if(g.rw(base+slot)!=stale)throw new AssertionError("premature initialization before CRT");
        g.stepFrame(700000);
        if(g.rw(base+slot)!=0||g.R[7]!=tag)throw new AssertionError("original CRT did not initialize the nullable branch");
        try{g.rw(base+slot+4);throw new AssertionError("opaque neighbor exposed");}
        catch(IllegalStateException e){if(!e.getMessage().contains("no convertido"))throw e;}
        g.ww(base+slot,changed);
        if(g.rw(base+slot)!=changed)throw new AssertionError("late write replaced by immutable zero");
    }
}
