package com.gba2apk.game;

public final class CrtBooleanByteIrqProbe {
    public static void main(String[] args) {
        if (!Program.NO_CARTRIDGE) throw new AssertionError("detached only");
        Game g = new Game(new byte[0]);
        int blocked = Integer.parseInt(args[0],16);
        int base = 0x02000400;
        try {
            for (int frame = 0; frame < 4; frame++) g.stepLogicFrame(700000);
        } catch (IllegalStateException failure) {
            if (blocked == 0 || !failure.getMessage().contains("dato IWRAM no convertido: 0x"+Integer.toHexString(blocked))) throw failure;
            if (blocked != 0x03000455) assertIRQ(g,base);
            System.out.println("Expected guard: "+Integer.toHexString(blocked));
            return;
        }
        if (blocked != 0) throw new AssertionError("unproved byte not guarded");
        assertIRQ(g,base);
        if (g.rw(base+20)!=0x7c592ab1) throw new AssertionError("guest did not reach completion");
        System.out.println("PASS genuine IRQ consumed initializer then observed STRB mutation");
    }

    private static void assertIRQ(Game g,int base) {
        if (g.rw(base)!=142 || g.rw(base+4)!=21 || g.rw(base+8)!=2 ||
            (g.rw(base+12)&1)!=1 || g.rw(base+0x3c)!=0x12 || g.rw(base+0x44)!=1)
            throw new AssertionError("wrong IRQ mode/IF/read/writer sequence");
    }
}
