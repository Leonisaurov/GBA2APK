package com.gba2apk.game;

public final class FullBgBgr555Probe {
    public static void main(String[] a){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int stop=Integer.parseInt(a[0]),dst=Integer.parseInt(a[1]),src=Integer.parseInt(a[2]);
        Game g=new Game(new byte[0]);
        // Both PRAM banks are written through the same physical 16-bit
        // bus, but this transfer is allowed to change only its exact slot.
        for(int i=0;i<512;i++)g.wh(0x05000000+i*2,0x5249);
        PartialBgr555Probe.until(g,stop);
        for(int i=0;i<512;i++){
            int at=0x05000000+i*2,within=at-dst;
            int expected=within>=0&&within<32?Integer.parseInt(a[3+within/2]):0x5249;
            if(g.rh(at)!=expected)throw new AssertionError("palette mismatch at "+Integer.toHexString(at));
        }
        if(g.R[0]!=dst+32||g.R[1]!=src+32||g.R[2]!=0)throw new AssertionError("copy did not retain writeback");
        try{g.rh(src);throw new AssertionError("unscoped palette read");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
    }
}
