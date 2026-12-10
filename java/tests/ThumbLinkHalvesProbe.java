package com.gba2apk.game;
public final class ThumbLinkHalvesProbe {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("runtime must not contain a ROM");
        Game g=new Game(new byte[0]);
        g.stepFrame(700000);
        if(g.R[4]!=0x08001224||g.R[5]!=0x07fff228||
            g.R[6]!=0x08000235||g.R[7]!=0x5a||g.R[15]!=0x08000236)
            throw new AssertionError(String.format("LR+: %08x; LR-: %08x; return: %08x; marker: %x; PC: %08x",
                g.R[4],g.R[5],g.R[6],g.R[7],g.R[15]));
        System.out.println("PASS Thumb BL halves execute separately: positive and negative offsets, intervening branch and return");
    }
}
