package com.gba2apk.factory;

import java.lang.reflect.Constructor;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;

// Exercise the same Rhino context, filesystem allowlist, and paged bridge
// that Factory uses, without packaging or signing an APK.
public final class FactoryRomIrqProbe {
    public static void main(String[] args) throws Exception {
        if (args.length != 4) throw new IllegalArgumentException("STAGED_BUNDLE ROM OUTPUT BUDGET");
        Path inputs = Paths.get(args[0]), out = Paths.get(args[2]);
        Files.createDirectory(out);
        byte[] rom = Files.readAllBytes(Paths.get(args[1]));
        Factory.Bridge bridge;
        Factory.Progress progress = System.err::println;
        String hash = Factory.sha256(rom);
        // Both the recovered worktree and public branch use exactly the
        // same bridge under test, but the latter retains an asset opt-in.
        try {
            Constructor<Factory.Bridge> ctor = Factory.Bridge.class.getDeclaredConstructor(
                    byte[].class, Path.class, Path.class, String.class, Factory.Progress.class,
                    boolean.class, boolean.class);
            bridge = ctor.newInstance(rom, inputs, out, hash, progress, true, false);
        } catch (NoSuchMethodException e) {
            Constructor<Factory.Bridge> ctor = Factory.Bridge.class.getDeclaredConstructor(
                    byte[].class, Path.class, Path.class, String.class, Factory.Progress.class, boolean.class);
            bridge = ctor.newInstance(rom, inputs, out, hash, progress, true);
        }
        Factory.emit(bridge, inputs, Integer.parseInt(args[3]));
    }
}
