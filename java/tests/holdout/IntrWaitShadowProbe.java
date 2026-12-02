package com.gba2apk.game;

final class IntrWaitShadowProbe {
    public static void main(String[] args) {
        if (!Program.NO_CARTRIDGE) throw new AssertionError("not detached");
        Game g = new Game(new byte[0]);
        for (int i=0; i<4; i++) g.stepLogicFrame(700000);
        int[] offsets = {0,4,8,12,16,20,0x3c,0x40,0x44,0x48};
        for (int i=0; i<offsets.length; i++)
            System.out.printf(java.util.Locale.ROOT, "%s%08x", i==0 ? "" : " ",
                              g.rw(0x02000600+offsets[i]));
        System.out.println();
    }
}
