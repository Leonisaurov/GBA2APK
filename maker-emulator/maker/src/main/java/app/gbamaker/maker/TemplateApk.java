package app.gbamaker.maker;

import java.io.FilterInputStream;
import java.io.FilterOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.zip.CRC32;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

/** Streams a trusted Player template and a user-provided GBA cartridge into an unsigned APK. */
public final class TemplateApk {
    public static final String ROM_ENTRY = "assets/game.gba";
    public static final int MAX_ROM_BYTES = 32 * 1024 * 1024;
    private static final int MAX_MANIFEST_BYTES = 2 * 1024 * 1024;
    private static final long MAX_TEMPLATE_BYTES = 512L * 1024 * 1024;
    private static final int HEADER_BYTES = 192;

    private TemplateApk() {}

    @FunctionalInterface public interface ManifestTransform {
        byte[] transform(byte[] manifest) throws IOException;
    }

    /** Leaves all caller streams open. On error, discard the partial destination. */
    public static long materialize(InputStream playerApk, InputStream rom, OutputStream unsignedApk)
            throws IOException {
        return materialize(playerApk, rom, unsignedApk, null);
    }

    /**
     * Leaves all caller streams open. On error, discard the partial destination.
     * Template native libraries are compressed; the Player manifest must use extractNativeLibs=true.
     */
    public static long materialize(InputStream playerApk, InputStream rom, OutputStream unsignedApk,
                                   ManifestTransform patch) throws IOException {
        byte[] header = new byte[HEADER_BYTES];
        for (int i = 0; i < header.length; i++) {
            int b = rom.read();
            if (b < 0) throw new IOException("Truncated GBA header");
            header[i] = (byte)b;
        }
        if ((header[0xb2] & 255) != 0x96) throw new IOException("Invalid GBA header");

        CountingOutput target = new CountingOutput(unsignedApk);
        long total = 0;
        byte[] chunk = new byte[32768];
        Set<String> names = new HashSet<>();
        boolean manifest = false, dex = false;
        try (ZipInputStream in = new ZipInputStream(new FilterInputStream(playerApk) {
                 @Override public void close() {}
             }); ZipOutputStream out = new ZipOutputStream(target)) {
            ZipEntry entry;
            while ((entry = in.getNextEntry()) != null) {
                String name = entry.getName();
                if (!safeName(name) || names.size() >= 4096 || !names.add(name))
                    throw new IOException("Invalid or duplicate Player APK entry");
                if (name.equalsIgnoreCase(ROM_ENTRY) || name.regionMatches(true, 0, ROM_ENTRY + "/", 0, ROM_ENTRY.length() + 1))
                    throw new IOException("Player template already contains a cartridge");
                if (signature(name) || entry.isDirectory()) {
                    total += copy(in, null, chunk, MAX_TEMPLATE_BYTES - total);
                    continue;
                }
                boolean arsc = name.equals("resources.arsc");
                if (arsc && entry.getMethod() != ZipEntry.STORED)
                    throw new IOException("Player resources.arsc must be STORED");
                boolean nativeLib = name.startsWith("lib/") && name.endsWith(".so");
                if (name.equals("AndroidManifest.xml")) {
                    byte[] generated = readManifest(in, Math.min(MAX_MANIFEST_BYTES, MAX_TEMPLATE_BYTES - total));
                    total += generated.length;
                    verifyManifest(generated);
                    if (patch != null) {
                        generated = patch.transform(generated);
                        verifyManifest(generated);
                    }
                    ZipEntry fresh = new ZipEntry(name);
                    setStored(fresh, generated);
                    aligned(out, target, fresh);
                    out.write(generated);
                    manifest = true;
                } else {
                    ZipEntry fresh = new ZipEntry(name);
                    if (!nativeLib && entry.getMethod() == ZipEntry.STORED) {
                        fresh.setMethod(ZipEntry.STORED);
                        fresh.setSize(entry.getSize());
                        fresh.setCompressedSize(entry.getSize());
                        fresh.setCrc(entry.getCrc());
                        aligned(out, target, fresh);
                    } else {
                        out.putNextEntry(fresh);
                    }
                    long written = copy(in, out, chunk, MAX_TEMPLATE_BYTES - total);
                    if (name.equals("classes.dex")) {
                        if (written < 112) throw new IOException("Invalid Player DEX entry");
                        dex = true;
                    }
                    total += written;
                }
                out.closeEntry();
            }
            if (!manifest || !dex) throw new IOException("Missing required Player APK entries");
            out.putNextEntry(new ZipEntry(ROM_ENTRY));
            out.write(header);
            long romLength = header.length + copy(rom, out, chunk, MAX_ROM_BYTES - header.length);
            out.closeEntry();
            out.finish();
            return romLength;
        }
    }

    private static boolean safeName(String name) {
        if (name.isEmpty() || name.length() > 512 || name.startsWith("/") || name.indexOf('\\') >= 0
                || name.indexOf('\0') >= 0) return false;
        String path = name.endsWith("/") ? name.substring(0, name.length() - 1) : name;
        for (String segment : path.split("/", -1))
            if (segment.isEmpty() || segment.equals(".") || segment.equals("..")) return false;
        return true;
    }

    private static boolean signature(String name) {
        String upper = name.toUpperCase(Locale.ROOT);
        if (!upper.startsWith("META-INF/")) return false;
        String leaf = upper.substring(9);
        return leaf.indexOf('/') < 0 && (leaf.equals("MANIFEST.MF") || leaf.endsWith(".SF")
                || leaf.endsWith(".RSA") || leaf.endsWith(".DSA") || leaf.endsWith(".EC")
                || leaf.startsWith("SIG-"));
    }

    private static long copy(InputStream in, OutputStream out, byte[] chunk, long limit) throws IOException {
        long size = 0;
        int n;
        while ((n = in.read(chunk)) != -1) {
            if (n == 0) {
                final int single = in.read();
                if (single < 0) break;
                chunk[0] = (byte) single;
                n = 1;
            }
            size += n;
            if (size > limit) throw new IOException("APK or GBA input exceeds size limit");
            if (out != null) out.write(chunk, 0, n);
        }
        return size;
    }

    private static byte[] readManifest(InputStream in, long limit) throws IOException {
        if (limit < 8) throw new IOException("Player APK exceeds size limit");
        byte[] bytes = new byte[(int)limit];
        int size = 0;
        while (size < bytes.length) {
            int n = in.read(bytes, size, bytes.length - size);
            if (n < 0) return Arrays.copyOf(bytes, size);
            size += n;
        }
        if (in.read() != -1) throw new IOException("Player Android manifest exceeds size limit");
        return bytes;
    }

    private static void verifyManifest(byte[] bytes) throws IOException {
        if (bytes == null || bytes.length < 8 || bytes.length > MAX_MANIFEST_BYTES
                || bytes[0] != 3 || bytes[1] != 0 || bytes[2] != 8 || bytes[3] != 0
                || ((bytes[4] & 255) | ((bytes[5] & 255) << 8)
                    | ((bytes[6] & 255) << 16) | ((bytes[7] & 255) << 24)) != bytes.length)
            throw new IOException("Invalid Player binary Android manifest");
    }

    private static void setStored(ZipEntry entry, byte[] bytes) {
        CRC32 crc = new CRC32();
        crc.update(bytes);
        entry.setMethod(ZipEntry.STORED);
        entry.setSize(bytes.length);
        entry.setCompressedSize(bytes.length);
        entry.setCrc(crc.getValue());
    }

    private static void aligned(ZipOutputStream out, CountingOutput target, ZipEntry entry)
            throws IOException {
        // Android alignment extra (0xd935): two-byte alignment followed
        // by zero padding. Its whole record starts with four header bytes.
        long base = target.count + 30 + entry.getName().getBytes(StandardCharsets.UTF_8).length;
        if ((base & 3) != 0) {
            int pad = (int)(-(base + 6) & 3);
            byte[] extra = new byte[6 + pad];
            extra[0] = 0x35;
            extra[1] = (byte) 0xd9;
            extra[2] = (byte) (2 + pad);
            extra[4] = 4;
            entry.setExtra(extra);
        }
        out.putNextEntry(entry);
    }

    private static final class CountingOutput extends FilterOutputStream {
        long count;
        CountingOutput(OutputStream destination) { super(destination); }
        @Override public void write(int b) throws IOException { out.write(b); count++; }
        @Override public void write(byte[] b, int off, int len) throws IOException {
            out.write(b,off,len); count+=len;
        }
        @Override public void close() throws IOException { flush(); }
    }
}
