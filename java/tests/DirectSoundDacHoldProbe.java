package com.gba2apk.game;

import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.Arrays;

/** Direct Sound register/DAC vectors; no game code, Android, or emulator required. */
public final class DirectSoundDacHoldProbe {
    private static final int IO = 0x04000000;
    private static final Method ADVANCE;
    private static final Field HELD;
    static {
        try {
            ADVANCE = Game.class.getDeclaredMethod("advance", int.class);
            ADVANCE.setAccessible(true);
            HELD = Game.class.getDeclaredField("heldPcm");
            HELD.setAccessible(true);
        } catch (ReflectiveOperationException e) {
            throw new ExceptionInInitializerError(e);
        }
    }

    private static Game game(boolean psg, int bias, int route, int a, int b, int periodB) {
        Game g = new Game(new byte[0]);
        g.wh(IO + 0x84, 0x80);
        if (psg) {
            // Exercise the merged PCM path without adding a routed PSG signal.
            g.wh(IO + 0x80, 0);
            g.wh(IO + 0x68, 0xf080);
            g.wh(IO + 0x6c, 0x8000 | 1750);
        }
        g.wh(IO + 0x88, bias);
        g.wh(IO + 0x82, route | 0x8800);
        g.ww(IO + 0xa0, a);
        g.ww(IO + 0xa0, a); // eight A bytes: no FIFO underrun in six async ticks
        g.ww(IO + 0xa4, b);
        g.wh(IO + 0x100, 65536 - 512);
        g.wh(IO + 0x104, 65536 - periodB);
        g.wh(IO + 0x102, 0x80);
        g.wh(IO + 0x106, 0x80);
        return g;
    }

    private static short[] capture(Game g, int ticks) throws Exception {
        for (int i = 0; i < ticks; i++) ADVANCE.invoke(g, 512);
        short[] samples = new short[32];
        return Arrays.copyOf(samples, g.drainAudio(samples));
    }

    private static boolean equal(String label, short[] expected, short[] actual) {
        boolean ok = Arrays.equals(expected, actual);
        System.out.println((ok ? "PASS " : "FAIL ") + label + ": " + Arrays.toString(actual)
                + (ok ? "" : " != " + Arrays.toString(expected)));
        return ok;
    }

    public static void main(String[] args) throws Exception {
        if (!Program.NO_CARTRIDGE) throw new AssertionError("probe requires detached Java");
        boolean clipping = true, hold = true, common = true;
        for (boolean psg : new boolean[]{false, true}) {
            // Scale at full gain by 128. Clip each DAC against its own bias
            // headroom BEFORE averaging the two sides. Both bytes are signed.
            // 0x301's low bit is ignored: L clips to 8160 and R stays at -4096.
            String mode = psg ? "PSG stream" : "Direct";
            clipping &= equal(mode + " positive DAC headroom", new short[]{2032},
                    capture(game(psg, 0x301, 0x120c, 0x60606060, 0xe0e0e0e0, 512), 1));
            // L clips to -8192 and R stays at +4096.
            clipping &= equal(mode + " negative DAC headroom", new short[]{-2048},
                    capture(game(psg, 0x100, 0x120c, 0xa0a0a0a0, 0x20202020, 512), 1));

            // A on timer 0 (512 cycles), B on timer 1 (1536 cycles).
            // No clipping. The three-to-one periods distinguish stale held
            // B, a zero substituted for B, and a duplicated coincidence.
            Game async = game(psg, 0x200, 0x520c, 0xe020e020, 0xc040c040, 1536);
            int rate = async.audioRate();
            short[] held = new short[12];
            for (int i = 0; i < 6; i++) {
                ADVANCE.invoke(async, 512);
                int[] v = (int[]) HELD.get(async);
                held[2*i] = (short) v[0]; held[2*i+1] = (short) v[1];
            }
            hold &= equal(mode + " async FIFO holds (A, B) at each checkpoint",
                    new short[]{32, 0, -32, 0, 32, 64, -32, 64, 32, 64, -32, -64}, held);
            short[] pcm = capture(async, 0);
            if (psg || rate == 32768) {
                hold &= equal(mode + " async A/B held samples at 32768 Hz",
                        new short[]{2048, -2048, 6144, 2048, 6144, -6144}, pcm);
            } else {
                // No universal requirement for the public API's output rate.
                // This vector has 32,768-Hz expected samples only. A future
                // coherent resampler would need rate-specific expectations.
                common = false;
                System.out.println("NOTE " + mode + " async rate=" + rate +
                        " Hz, PCM=" + Arrays.toString(pcm) + "; fixed-rate vector not applied");
            }
        }
        if (!common) System.out.println("NOTE async hold remains unverified outside the common-rate mode");
        if (!clipping || !hold) throw new AssertionError("Direct Sound DAC headroom/async hold");
    }
}
