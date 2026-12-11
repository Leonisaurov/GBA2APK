package com.gba2apk.game;

public final class TimerProbe {
    public static void main(String[] args) {
        if (!Program.NO_CARTRIDGE) throw new AssertionError("requires detached Java");
        Game game = new Game(new byte[0]);
        game.stepLogicFrame(900000);
        int base = 0x02000300;
        if (game.rw(base) != 1) throw new AssertionError("missing completion");
        System.out.printf("%d %d %d %d %d %d%n",
                game.rh(base + 4), game.rh(base + 6), game.rh(base + 8),
                game.rh(base + 10) & 8, game.rh(base + 12) & 8, game.rh(base + 14) & 8);
    }
}
