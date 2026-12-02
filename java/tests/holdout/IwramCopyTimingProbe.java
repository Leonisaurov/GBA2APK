package com.gba2apk.game;

public final class IwramCopyTimingProbe {
    public static void main(String[] args) {
        if (!Program.NO_CARTRIDGE) throw new AssertionError("must use detached AOT");
        Game g = new Game(new byte[0]);
        g.stepLogicFrame(700000);
        final int base = 0x02000400;
        if (g.rw(base+20)!=0x7c592ab1) throw new AssertionError("guest did not finish");
        for (int offset : new int[]{0,4,8,12,16,20,0x3c,0x40,0x44,0x48}) {
            if (offset!=0) System.out.print(" ");
            System.out.printf("%08x", g.rw(base+offset));
        }
        System.out.println();
    }
}
