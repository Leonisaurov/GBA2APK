package com.gba2apk.game;

public final class KeypadProbe {
    public static void main(String[] args) {
        if (!Program.NO_CARTRIDGE) throw new AssertionError("requires detached Java");
        Game game = new Game(new byte[0]);
        game.keys(Integer.parseInt(args[0]));
        game.stepLogicFrame(900000);
        int base = 0x02000300;
        if (game.rh(base) != 1) throw new AssertionError("missing completion");
        System.out.printf("%04x", game.rh(base + 2));
        for (int i = 0; i < 12; i++)
            System.out.printf(" %04x:%d", game.rh(base + 6 + i * 4), game.rh(base + 4 + i * 4) >>> 12 & 1);
        System.out.println();
    }
}
