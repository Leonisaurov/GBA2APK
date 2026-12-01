package com.gba2apk.game;

import java.lang.reflect.InvocationTargetException;

public final class BiosVisualBranchesProbe {
    public static void main(String[] args) throws Exception {
        int selected=Integer.parseInt(args[0]);
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge unexpectedly allowed");
        g.stepFrame(700000);
        final int[] dest={0x02000030,0x02000050},source={0x08000580,0x080005a0};
        final int[] words={0x89674523,0x78563412};
        if(g.rw(dest[selected])!=words[selected]||g.rw(dest[1-selected])!=0)
            throw new AssertionError("selected resource or untouched alternative is incorrect");
        if(g.R[0]!=source[selected]+9||g.R[1]!=dest[selected]+4)
            throw new AssertionError("original BIOS arguments/results are wrong");
        Game mixed=new Game(new byte[0]);mixed.R[14]=0x08000233;mixed.CPSR|=0x20;
        mixed.R[0]=source[selected];mixed.R[1]=dest[1-selected];
        try {
            NativeBiosVisual.class.getDeclaredMethod("veneer0",Game.class).invoke(null,mixed);
            throw new AssertionError("mixed arguments were accepted");
        } catch(InvocationTargetException e) {
            Throwable error=e.getCause();
            if(!(error instanceof IllegalStateException)||!error.getMessage().contains("cartucho no traducida"))throw e;
        }
        if(mixed.rw(dest[0])!=0||mixed.rw(dest[1])!=0)
            throw new AssertionError("mixed arguments wrote memory");
    }
}
