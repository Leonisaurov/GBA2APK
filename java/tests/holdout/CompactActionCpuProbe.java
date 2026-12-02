package com.gba2apk.game;
public final class CompactActionCpuProbe {
    public static void main(String[] args) {
        if (!Program.NO_CARTRIDGE) throw new AssertionError("detached AOT required");
        Game g=new Game(new byte[0]);g.stepLogicFrame(700000);
        int p=0x02000400;
        for(int off:new int[]{0,4,8,12,16,20,0x3c,0x40,0x44,0x48})
            System.out.printf("%08x%s",g.rw(p+off),off==0x48?"\n":" ");
    }
}
