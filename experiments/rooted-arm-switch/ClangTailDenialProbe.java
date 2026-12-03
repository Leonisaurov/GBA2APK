package com.gba2apk.game;
public final class ClangTailDenialProbe {
    public static void main(String[] args) {
        if (!Program.NO_CARTRIDGE) throw new AssertionError("expected detached Java");
        Game g = new Game(new byte[0]);
        try {
            g.stepLogicFrame(300000);
            throw new AssertionError("unsupported table did not reject");
        } catch (IllegalStateException e) {
            if (!e.getMessage().contains("lectura de cartucho no traducida")) throw e;
            if (g.rw(0x02000000)!=0 || g.rw(0x02000008)!=0 ||
                g.rw(0x02000010)!=0 || g.rw(0x02000200)!=0)
                throw new AssertionError("unexpected store after unresolved dispatch");
            System.out.println("PASS Java denial: "+e.getMessage());
        }
    }
}
