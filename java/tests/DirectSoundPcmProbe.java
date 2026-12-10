package com.gba2apk.game;

import java.io.BufferedOutputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Paths;

/** Captures the actual mono stream used by the product; the translated test has no cartridge. */
public final class DirectSoundPcmProbe {
    public static void main(String[] args) throws Exception {
        if (!Program.NO_CARTRIDGE) throw new AssertionError("se requiere Java sin ROM");
        Game g = new Game(new byte[0]);
        short[] pcm = new short[1024];
        int expect = Integer.parseInt(args[1]);
        try (OutputStream out = new BufferedOutputStream(Files.newOutputStream(Paths.get(args[0])))) {
            for (int f = 0; f < 18; f++) {
                g.stepFrame(700000);
                if (g.audioRate() != expect) throw new AssertionError("frecuencia inesperada: " + g.audioRate());
                int n = g.drainAudio(pcm);
                if (n == pcm.length) throw new AssertionError("posible truncamiento de PCM");
                for (int i = 0; i < n; i++) { out.write(pcm[i]); out.write(pcm[i] >>> 8); }
            }
        }
    }
}
