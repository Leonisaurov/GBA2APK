package com.gba2apk.game;

import java.lang.reflect.Method;

/** A host replay of independently measured prefixes, not a translator implementation. */
public final class PrefixAccountingProbe {
    private static final int TIMER0 = 0x04000100, TIMER1 = TIMER0 + 4, IF = 0x04000202;
    private static final int IRQ = 8, KEYPAD_IRQ = 1 << 12, TOTAL = 1024;
    private static final Method ADVANCE;
    static {
        try {
            ADVANCE = Game.class.getDeclaredMethod("advance", int.class);
            ADVANCE.setAccessible(true);
        } catch (ReflectiveOperationException e) {
            throw new ExceptionInInitializerError(e);
        }
    }
    private static void tick(Game game, int cycles) throws Exception {
        if (cycles < 0) throw new AssertionError("negative credit");
        ADVANCE.invoke(game, cycles);
    }
    private static void eq(String what, int result, int expected) {
        if (result != expected) throw new AssertionError(what + ": " + result + " != " + expected);
    }

    // Absolute guest prefixes from the zero-reload capture. The timer-1 control
    // starts before Timer0; it witnesses all charges, not just the active interval.
    private static void replay(int active, int stop, int reloadWord, int mode) throws Exception {
        Game game = new Game(new byte[0]);
        game.wh(0x04000132, 0x4001);
        game.keys(1);
        eq("unrelated keypad IRQ seeded", game.rh(IF), KEYPAD_IRQ);
        game.ww(TIMER1, 0x00800000);
        game.ww(TIMER0, reloadWord);
        int irq = (reloadWord & 0x00400000) != 0 ? IRQ : 0;
        int reload = reloadWord & 65535;
        int period = 65536 - reload;
        int prior = 0;
        int first = mode == 1 ? 0 : active;
        int second = mode == 1 ? 0 : stop;
        tick(game, first - prior); prior = first;
        eq("prefix active", game.rh(TIMER0), reload + first % period);
        eq("prefix IF", game.rh(IF) & IRQ, first >= period ? irq : 0);

        tick(game, second - prior); prior = second;
        eq("IF before stop", game.rh(IF) & IRQ, second >= period ? irq : 0);
        game.wh(TIMER0 + 2, (short) 0);
        int stopped = game.rh(TIMER0);
        eq("stop uses all enabled cycles", stopped, reload + second % period);
        eq("IF is latched through stop", game.rh(IF) & IRQ, second >= period ? irq : 0);
        game.wh(IF, (short) IRQ);
        int remainder = mode == 2 ? TOTAL : TOTAL - prior;
        tick(game, remainder);
        eq("stopped counter is frozen", game.rh(TIMER0), stopped);
        eq("acknowledge clears only Timer0 and is not reasserted", game.rh(IF), KEYPAD_IRQ);
        eq("independent clock / no double credit", game.rh(TIMER1), TOTAL + (mode == 2 ? stop : 0));
    }
    public static void main(String[] args) throws Exception {
        if (!Program.NO_CARTRIDGE) throw new AssertionError("requires detached Java");
        int[][] captures = {{157,345}, {171,359}, {79,183}, {87,191}};
        for (int[] pair : captures) {
            for (int config : new int[]{0x00800000, 0x00c0fff0}) {
                replay(pair[0], pair[1], config, 0); // split charge and pay only remainder
                replay(pair[0], pair[1], config, 1); // late-only: misses overflow when IRQ enabled
                replay(pair[0], pair[1], config, 2); // double debit: guard clock detects overcount
            }
        }
        // For fff0, distinguish exactly the pre-overflow and overflow grant.
        replay(15, 15, 0x00c0fff0, 0);
        replay(16, 16, 0x00c0fff0, 0);
        System.out.println("PASS 26 timer prefix, late-charge, double-credit and IRQ-edge checks");
    }
}
