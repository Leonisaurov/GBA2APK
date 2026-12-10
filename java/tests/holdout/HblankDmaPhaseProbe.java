package com.gba2apk.game;

import java.lang.reflect.Method;

// Diagnostic harness only: vary CPU/LCD starting phase without changing
// translated instructions, DMA descriptors or the timer probe.
final class HblankDmaPhaseProbe {
    public static void main(String[] args) throws Exception {
        Method advance=Game.class.getDeclaredMethod("advance",int.class);
        advance.setAccessible(true);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected detached");
        for(int offset=0;offset<24;offset++){
            System.out.printf(java.util.Locale.ROOT,"%02d",offset);
            for(boolean timed:new boolean[]{false,true}){
                Game g=new Game(new byte[0]);
                if(timed)g.enableExperimentalTimedRamDma();
                advance.invoke(g,offset);
                g.stepLogicFrame(300000);
                if(g.rw(0x02000b14)!=0x7c592ab1||(g.rh(0x04000202)&0x100)==0)
                    throw new AssertionError("missing DMA completion");
                System.out.printf(java.util.Locale.ROOT," %d %d",g.rw(0x02000b00),g.rh(0x03000080));
            }
            System.out.println();
        }
    }
}
