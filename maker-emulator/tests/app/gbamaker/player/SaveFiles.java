package app.gbamaker.player;

import java.io.EOFException;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.Locale;
import java.util.Objects;

/** Opaque battery and snapshot storage. Use an app-private directory. */
public final class SaveFiles {
    public static final int SLOT_COUNT = 5;
    public static final int MAX_BATTERY_BYTES = 1024 * 1024;
    public static final int MAX_STATE_BYTES = 16 * 1024 * 1024;
    private final File directory;

    public SaveFiles(File appFilesDir, String romSha256) {
        Objects.requireNonNull(appFilesDir, "appFilesDir");
        if (romSha256 == null || !romSha256.matches("[0-9A-Fa-f]{64}")) {
            throw new IllegalArgumentException("Expected a ROM SHA-256 digest");
        }
        directory = new File(new File(appFilesDir, "saves"), romSha256.toLowerCase(Locale.ROOT));
    }

    public synchronized byte[] readBattery() throws IOException { return read("battery.sav", MAX_BATTERY_BYTES); }
    public synchronized void writeBattery(byte[] bytes) throws IOException { write("battery.sav", bytes, MAX_BATTERY_BYTES); }
    public synchronized byte[] readAuto() throws IOException { return read("auto.state", MAX_STATE_BYTES); }
    public synchronized void writeAuto(byte[] bytes) throws IOException { write("auto.state", bytes, MAX_STATE_BYTES); }
    public synchronized byte[] readQuick() throws IOException { return read("quick.state", MAX_STATE_BYTES); }
    public synchronized void writeQuick(byte[] bytes) throws IOException { write("quick.state", bytes, MAX_STATE_BYTES); }
    public synchronized byte[] readSlot(int slot) throws IOException { return read(slotName(slot), MAX_STATE_BYTES); }
    public synchronized void writeSlot(int slot, byte[] bytes) throws IOException { write(slotName(slot), bytes, MAX_STATE_BYTES); }

    private static String slotName(int slot) {
        if (slot < 1 || slot > SLOT_COUNT) {
            throw new IllegalArgumentException("Slot must be 1.." + SLOT_COUNT);
        }
        return "slot-" + slot + ".state";
    }

    private byte[] read(String name, int limit) throws IOException {
        File target = new File(directory, name);
        // Determine length from the open descriptor, not the path: a second
        // instance could atomically replace that path during the read.
        if (Files.notExists(target.toPath())) return null;
        try (FileInputStream in = new FileInputStream(target)) {
            long length = in.getChannel().size();
            if (length <= 0 || length > limit) throw new IOException("Invalid save size: " + name);
            byte[] bytes = new byte[(int) length];
            for (int offset = 0; offset < bytes.length;) {
                int count = in.read(bytes, offset, bytes.length - offset);
                if (count < 0) throw new EOFException("Save truncated: " + name);
                offset += count;
            }
            if (in.read() != -1) throw new IOException("Save changed during read: " + name);
            return bytes;
        }
    }

    private void write(String name, byte[] bytes, int limit) throws IOException {
        Objects.requireNonNull(bytes, "bytes");
        if (bytes.length <= 0 || bytes.length > limit) throw new IOException("Invalid save size: " + name);
        Path parent = directory.toPath();
        Files.createDirectories(parent);
        Path target = parent.resolve(name);
        Path temp = Files.createTempFile(parent, ".pending-", ".tmp");
        try {
            try (FileOutputStream out = new FileOutputStream(temp.toFile())) {
                out.write(bytes);
                out.getFD().sync();
            }
            // Do not fall back to copy/delete: the old slot must stay intact
            // until the new bytes can replace it in one filesystem operation.
            Files.move(temp, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        } finally {
            Files.deleteIfExists(temp);
        }
    }
}
