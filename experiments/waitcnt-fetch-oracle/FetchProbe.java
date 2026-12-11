package com.gba2apk.game;

public final class FetchProbe {
    public static void main(String[] args) {
        if (!Program.NO_CARTRIDGE) throw new AssertionError("requires detached Java");
        Game game = new Game(new byte[0]);
        game.stepLogicFrame(900000);
        if (game.rw(0x02000300) != 1) throw new AssertionError("missing completion");
        System.out.println(game.rh(0x02000304));
    }
}
