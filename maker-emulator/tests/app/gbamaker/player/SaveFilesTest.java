package app.gbamaker.player;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicReference;

public final class SaveFilesTest {
    private static final String ROM = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    private static final String OTHER = "1123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    public static void main(String[] args) throws Exception {
        Path root = Files.createTempDirectory("gba-maker-saves");
        try {
            SaveFiles first = new SaveFiles(root.toFile(), ROM);
            SaveFiles reopen = new SaveFiles(root.toFile(), ROM.toUpperCase(Locale.ROOT));
            SaveFiles other = new SaveFiles(root.toFile(), OTHER);
            check(first.readBattery() == null && first.readAuto() == null && first.readQuick() == null, "empty");
            for (int s = 1; s <= SaveFiles.SLOT_COUNT; s++) check(first.readSlot(s) == null, "empty slot");
            first.writeBattery(new byte[]{1, 2});
            first.writeAuto(new byte[]{3});
            first.writeQuick(new byte[]{4, 5, 6});
            for (int s = 1; s <= SaveFiles.SLOT_COUNT; s++) first.writeSlot(s, new byte[]{(byte) (10 + s)});
            equal(reopen.readBattery(), new byte[]{1, 2});
            equal(reopen.readAuto(), new byte[]{3});
            equal(reopen.readQuick(), new byte[]{4, 5, 6});
            for (int s = 1; s <= SaveFiles.SLOT_COUNT; s++) equal(reopen.readSlot(s), new byte[]{(byte) (10 + s)});
            check(other.readBattery() == null && other.readSlot(1) == null, "ROM isolation");
            other.writeBattery(new byte[]{22});
            equal(first.readBattery(), new byte[]{1, 2});
            expect(IllegalArgumentException.class, () -> new SaveFiles(root.toFile(), "../whatever"));
            expect(IllegalArgumentException.class, () -> first.readSlot(0));
            expect(IllegalArgumentException.class, () -> first.writeSlot(SaveFiles.SLOT_COUNT + 1, new byte[]{1}));
            expect(IOException.class, () -> first.writeQuick(new byte[0]));
            expect(IOException.class, () -> first.writeBattery(new byte[SaveFiles.MAX_BATTERY_BYTES + 1]));
            equal(reopen.readQuick(), new byte[]{4, 5, 6});
            equal(reopen.readBattery(), new byte[]{1, 2});

            Path dir = root.resolve("saves").resolve(ROM);
            Files.write(dir.resolve(".pending-interrupted.tmp"), new byte[]{99, 99});
            equal(reopen.readQuick(), new byte[]{4, 5, 6});
            // A directory at one destination forces the real atomic publish
            // to fail after the new temp was written/synced.
            Path obstacle = dir.resolve("slot-1.state");
            Files.delete(obstacle);
            Files.createDirectory(obstacle);
            Files.write(obstacle.resolve("untouched"), new byte[]{42});
            expect(IOException.class, () -> first.writeSlot(1, new byte[]{33}));
            equal(Files.readAllBytes(obstacle.resolve("untouched")), new byte[]{42});
            try (java.util.stream.Stream<Path> paths = Files.list(dir)) {
                check(paths.filter(p -> p.getFileName().toString().startsWith(".pending-")).count() == 1L, "failed commit leaked temp");
            }

            // Independent instances race intentionally. Open descriptor I/O
            // must see one complete generation despite replacements and lengths.
            byte[] shortBytes = new byte[8192];
            byte[] longBytes = new byte[24017];
            Arrays.fill(shortBytes, (byte) 11);
            Arrays.fill(longBytes, (byte) 85);
            first.writeQuick(shortBytes);
            AtomicReference<Throwable> failure = new AtomicReference<>();
            Thread writer = new Thread(() -> {
                try {
                    for (int n = 0; n < 50; n++) first.writeQuick((n & 1) == 0 ? longBytes : shortBytes);
                } catch (Throwable e) { failure.set(e); }
            });
            writer.start();
            try {
                for (int n = 0; n < 250; n++) {
                    byte[] actual = reopen.readQuick();
                    check(Arrays.equals(actual, shortBytes) || Arrays.equals(actual, longBytes), "torn generation");
                }
            } finally { writer.join(); }
            if (failure.get() != null) throw new AssertionError("writer", failure.get());
            equal(reopen.readQuick(), shortBytes);
            System.out.println("PASS SaveFiles namespaces, atomic replacement/failure, 50 writes and 250 concurrent reads");
        } finally { remove(root.toFile()); }
    }

    private interface Checked { void run() throws Exception; }
    private static void expect(Class<? extends Throwable> kind, Checked action) throws Exception {
        try { action.run(); } catch (Throwable e) {
            if (kind.isInstance(e)) return;
            throw e;
        }
        throw new AssertionError("Expected " + kind.getName());
    }
    private static void equal(byte[] actual, byte[] expected) { check(Arrays.equals(actual, expected), "save bytes mismatch"); }
    private static void check(boolean ok, String label) { if (!ok) throw new AssertionError(label); }
    private static void remove(File file) {
        File[] parts = file.listFiles();
        if (parts != null) for (File part : parts) remove(part);
        if (!file.delete()) throw new AssertionError("Cannot remove test file: " + file);
    }
}
