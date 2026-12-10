package com.gba2apk.game;

public final class LateRamCopyProbe {
    public static void main(String[] a){
        Game g=new Game(new byte[0]);
        int addr=Integer.parseInt(a[0]),marker=Integer.parseInt(a[1]);
        g.keys(0);g.stepFrame(700000);
        if(g.R[7]==marker)throw new AssertionError("a late bank ran before the trigger");
        try{g.requireStartupCode(addr,4);throw new AssertionError("late bank installed without a trigger");}
        catch(IllegalStateException e){if(!e.getMessage().contains("todavía no preparada"))throw e;}
        g.keys(1);g.stepFrame(700000);
        if(g.R[7]!=marker)throw new AssertionError("missing final marker after keys and CPUSet");
        g.requireStartupCode(addr,4);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("late copied code used a ROM at runtime");
        System.out.println("PASS keys trigger a late Thumb CpuSet/CpuFastSet and the copied RAM code with no ROM");
    }
}
