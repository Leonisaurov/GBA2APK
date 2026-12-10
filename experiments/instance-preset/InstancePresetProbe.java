package com.gba2apk.game;

import java.nio.file.Files;
import java.nio.file.Paths;

/** Initializer writes the tail once; evaluator reads the live, mutable instance. */
public final class InstancePresetProbe {
    private static final int[] WORDS = {7,-12,0,-1,15,-9,0x1100013,42,0x07654321};
    private static final int FIRST = 420, SIZE = 456;
    private static final int SENTINEL = 0xdef0face;
    private static int weighted(int a, int b) { return a * 3 + b * 5; }

    static void check(Game g, int object, int[] words) {
        for (int off = -16; off < SIZE + 16; off += 4) {
            int expected = off == 0 ? weighted(words[0], words[1]) :
                off >= FIRST && off < SIZE ? words[(off - FIRST)/4] : SENTINEL ^ off;
            int actual = g.rw(object + off);
            if (expected != actual) throw new AssertionError("EWRAM at offset " + off +
                ": expected " + Integer.toHexString(expected) + " but was " + Integer.toHexString(actual));
        }
    }

    public static void main(String[] args) throws Exception {
        Game g = new Game(Files.readAllBytes(Paths.get(args[0])));
        int object = Integer.decode(args[1]), entry = Integer.decode(args[2]);
        for (int off = -16; off < SIZE + 16; off += 4) g.ww(object + off, SENTINEL ^ off);
        g.stepLogicFrame(350000);
        check(g, object, WORDS);
        for (int[] fields : new int[][]{{0x7fffffff,-0x80000000},{-11,19}}) {
            int[] edited = WORDS.clone();
            for (int i=0;i<fields.length;i++) {
                edited[i] = fields[i];
                g.ww(object+FIRST+4*i, fields[i]);
            }
            if ((g.CPSR & 32) == 0) throw new AssertionError("wrong execution mode");
            g.R[15] = entry; // evaluate without re-running construction
            g.stepLogicFrame(350000);
            check(g, object, edited);
        }
        System.out.println("PASS: " + args[1] + " exact preset writes, intact adjacent words, and live signed/overflow arithmetic");
    }
}
