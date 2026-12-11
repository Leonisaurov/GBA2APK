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
    static final String PRIVATE_BATTLE_ENTRY = "assets/private-battle.cap";
    public static final String COOP_PROFILE_ENTRY = "assets/coop-profile.v1";
    public static final String COVER_CREDITS_ENTRY = "assets/COVER-CREDITS.txt";
    // APKC / AAPT2 lower drawable-nodpi to drawable-nodpi-v4.
    public static final String ICON_ENTRY = "res/drawable-nodpi-v4/maker_game_icon.png";
    public static final int ICON_SIZE = 192;
    static final int MAX_ICON_BYTES = 256 * 1024;
    private static final byte[] PNG_SIGNATURE = {(byte)137,80,78,71,13,10,26,10};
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
        return materialize(playerApk, rom, unsignedApk, patch, null);
    }

    /**
     * Optionally replaces the one compiled launcher drawable in the trusted template.
     * Provide only the normalized square PNG, never the original image stream.
     */
    public static long materialize(InputStream playerApk, InputStream rom, OutputStream unsignedApk,
                                   ManifestTransform patch, byte[] iconPng) throws IOException {
        return materialize(playerApk,rom,unsignedApk,patch,iconPng,null);
    }

    public static long materialize(InputStream playerApk, InputStream rom, OutputStream unsignedApk,
                                   ManifestTransform patch, byte[] iconPng, String coverCredits) throws IOException {
        return materialize(playerApk,rom,unsignedApk,patch,iconPng,coverCredits,null);
    }

    static long materialize(InputStream playerApk, InputStream rom, OutputStream unsignedApk,
                            ManifestTransform patch, byte[] iconPng, String coverCredits,
                            byte[] admittedCoopProfile) throws IOException {
        return materializePrivate(playerApk,rom,unsignedApk,patch,iconPng,coverCredits,admittedCoopProfile,null);
    }

    static long materializePrivate(InputStream playerApk, InputStream rom, OutputStream unsignedApk,
                                   ManifestTransform patch, byte[] iconPng, String coverCredits,
                                   byte[] admittedCoopProfile, PrivateBattleImport.Record battleRecord) throws IOException {
        final byte[] battle=battleRecord==null?null:battleRecord.bytes();
        if(battle!=null && admittedCoopProfile!=null)
            throw new IOException("Two cooperative purposes cannot share this template");
        // Only the Maker import stage supplies admission. The Player still
        // verifies this signed record independently against its loaded ROM.
        final byte[] coop=admittedCoopProfile==null?null:admittedCoopProfile.clone();
        if(coop!=null && (coop.length<121||coop.length>185||
                coop[0]!='G'||coop[1]!='C'||coop[2]!='P'||coop[3]!='R'))
            throw new IOException("Invalid co-op profile envelope");
        byte[] credits=coverCredits==null?null:coverCredits.getBytes(StandardCharsets.UTF_8);
        if(credits!=null && (credits.length>16*1024 || iconPng==null))
            throw new IOException("Invalid icon attribution");
        final byte[] icon;
        if (iconPng == null) {
            icon = null;
        } else {
            if (iconPng.length > MAX_ICON_BYTES) throw new IOException("Launcher PNG exceeds size limit");
            icon = iconPng.clone();
            verifyIcon(icon);
        }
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
        boolean manifest = false, dex = false, iconWritten = false;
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
                if (name.equalsIgnoreCase(COOP_PROFILE_ENTRY) ||
                        name.regionMatches(true,0,COOP_PROFILE_ENTRY+"/",0,COOP_PROFILE_ENTRY.length()+1))
                    throw new IOException("Player template already contains a co-op profile");
                if (name.equalsIgnoreCase(PRIVATE_BATTLE_ENTRY) ||
                        name.regionMatches(true,0,PRIVATE_BATTLE_ENTRY+"/",0,PRIVATE_BATTLE_ENTRY.length()+1))
                    throw new IOException("Player template already contains a battle capability");
                if (name.equalsIgnoreCase(COVER_CREDITS_ENTRY)) throw new IOException("Player template already contains cover credits");
                if (icon != null && name.equalsIgnoreCase(ICON_ENTRY) && !name.equals(ICON_ENTRY))
                    throw new IOException("Unexpected launcher icon path in Player APK");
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
                } else if (icon != null && name.equals(ICON_ENTRY)) {
                    byte[] placeholder = readBounded(in, Math.min(MAX_ICON_BYTES, MAX_TEMPLATE_BYTES - total),
                            "Player launcher PNG exceeds size limit");
                    total += placeholder.length;
                    verifyIcon(placeholder);
                    ZipEntry fresh = new ZipEntry(name);
                    setStored(fresh, icon);
                    aligned(out, target, fresh);
                    out.write(icon);
                    iconWritten = true;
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
            if (icon != null && !iconWritten) throw new IOException("Missing compiled Player launcher icon");
            if (!manifest || !dex) throw new IOException("Missing required Player APK entries");
            if(credits!=null){
                out.putNextEntry(new ZipEntry(COVER_CREDITS_ENTRY));
                out.write(credits);
                out.closeEntry();
            }
            if(coop!=null){
                out.putNextEntry(new ZipEntry(COOP_PROFILE_ENTRY));
                out.write(coop);
                out.closeEntry();
            }
            if(battle!=null){
                out.putNextEntry(new ZipEntry(PRIVATE_BATTLE_ENTRY));
                out.write(battle);
                out.closeEntry();
            }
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
        return readBounded(in, limit, "Player Android manifest exceeds size limit");
    }

    private static byte[] readBounded(InputStream in, long limit, String error) throws IOException {
        if (limit < 0) throw new IOException(error);
        byte[] bytes = new byte[(int)limit];
        int size = 0;
        while (size < bytes.length) {
            int n = in.read(bytes, size, bytes.length - size);
            if (n < 0) return Arrays.copyOf(bytes, size);
            size += n;
        }
        if (in.read() != -1) throw new IOException(error);
        return bytes;
    }

    private static int networkWord(byte[] bytes, int at) {
        return ((bytes[at] & 255) << 24) | ((bytes[at+1] & 255) << 16)
                | ((bytes[at+2] & 255) << 8) | (bytes[at+3] & 255);
    }

    // Bounds/shape/integrity check for the encoder's output and for the trusted
    // compiled placeholder. Image decoding and normalization live in GameArtwork.
    static void verifyIcon(byte[] bytes) throws IOException {
        IOException invalid = new IOException("Invalid 192x192 launcher PNG");
        if (bytes.length < 57 || bytes.length > MAX_ICON_BYTES) throw invalid;
        for (int i=0; i<PNG_SIGNATURE.length; i++) if (bytes[i] != PNG_SIGNATURE[i]) throw invalid;
        CRC32 crc = new CRC32();
        boolean data = false;
        int at = PNG_SIGNATURE.length;
        while (at <= bytes.length - 12) {
            final int size = networkWord(bytes, at), type = networkWord(bytes, at+4);
            if (size < 0 || size > bytes.length-at-12) throw invalid;
            crc.reset();
            crc.update(bytes, at+4, size+4);
            if ((int)crc.getValue() != networkWord(bytes, at+8+size)) throw invalid;
            if (at == PNG_SIGNATURE.length) {
                if (type != 0x49484452 || size != 13 || networkWord(bytes, at+8) != ICON_SIZE
                        || networkWord(bytes, at+12) != ICON_SIZE || bytes[at+18] != 0
                        || bytes[at+19] != 0 || (bytes[at+20] & 255) > 1) throw invalid;
            } else if (type == 0x49484452) throw invalid;
            if (type == 0x49444154 && size > 0) data = true;
            at += size+12;
            if (type == 0x49454e44) {
                if (!data || size != 0 || at != bytes.length) throw invalid;
                return;
            }
        }
        throw invalid;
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
