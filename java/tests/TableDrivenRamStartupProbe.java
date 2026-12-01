package com.gba2apk.game;

public final class TableDrivenRamStartupProbe {
    public static void main(String[] a){
        int[] v=new int[a.length];for(int i=0;i<v.length;i++)v[i]=Integer.parseInt(a[i]);
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("bad executable model");
        g.ww(v[0]-4,0x12345678);g.ww(v[1]+64,0x89abcdef);
        for(int i=0;i<20;i+=4)g.ww(v[2]+i,0xa5a5a5a5);
        g.stepFrame(700000);
        if(g.R[5]!=v[3]||g.R[7]!=v[4]||g.R[6]!=v[5]||g.rw(v[0]+16)!=v[5]||
                g.rw(v[0]-4)!=0x12345678||g.rw(v[1]+64)!=0x89abcdef||g.rw(v[2]+16)!=0xa5a5a5a5)
            throw new AssertionError("the CRT did not execute both banks or clobbered their neighbor");
        for(int i=0;i<16;i+=4)if(g.rw(v[2]+i)!=0)throw new AssertionError("missing zero fill");
        g.requireStartupCode(v[0],12);g.requireStartupCode(v[1],10);
        if(v[6]==1)g.ww(v[0]+20,v[1]|1);
        else g.R[2]=v[1]|1;
        try{Program.run(g,v[0]+8);throw new AssertionError("unproved RAM veneer target accepted");}
        catch(IllegalStateException e){if(!e.getMessage().contains("destino de llamada RAM no comprobado"))throw e;}
        System.out.println("PASS CRT installs ARM and Thumb in IWRAM/EWRAM, preserves adjacent RAM, and guards the tail branch back to ROM");
    }
}
