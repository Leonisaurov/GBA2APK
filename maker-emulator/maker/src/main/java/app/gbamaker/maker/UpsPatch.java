package app.gbamaker.maker;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.EOFException;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.InterruptedIOException;
import java.io.RandomAccessFile;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.Arrays;
import java.util.Locale;
import java.util.zip.CRC32;
import java.util.zip.CheckedInputStream;
import java.util.zip.CheckedOutputStream;

/** Forward-only UPS1 for private staged GBA files. CRC32 checks consistency, not authenticity. */
public final class UpsPatch {
    private static final int MAX_ROM = 32 * 1024 * 1024;
    private static final int MIN_ROM = 192;
    private static final int MAX_PATCH = 128 * 1024 * 1024;
    private static final int BUFFER = 16 * 1024;
    private static final int MIN_PATCH = 4 + 2 + 12;

    private UpsPatch() {}

    /** Writes a complete verified output, or leaves all supplied files unchanged. */
    public static void apply(File source, File patch, File output) throws IOException {
        final Path src = source.toPath();
        final Path ups = patch.toPath();
        final Path dst = output.toPath().toAbsolutePath();
        if (Files.isSymbolicLink(dst) || same(source, output) || same(patch, output))
            throw new IOException("El resultado UPS debe ir en un archivo distinto.");
        if (!Files.isRegularFile(src) || !Files.isRegularFile(ups))
            throw new IOException("La ROM y el parche UPS deben ser archivos normales.");
        final long sourceLength = Files.size(src);
        final long length = Files.size(ups);
        if (sourceLength < MIN_ROM || sourceLength > MAX_ROM)
            throw new IOException("La ROM base debe medir entre 192 bytes y 32 MiB.");
        if (length < MIN_PATCH || length > MAX_PATCH)
            throw new IOException("El parche UPS está truncado o supera 128 MiB.");

        long sourceCrc, targetCrc, patchCrc;
        try (RandomAccessFile footer = new RandomAccessFile(patch, "r")) {
            footer.seek(length - 12);
            sourceCrc = crcWord(footer);
            targetCrc = crcWord(footer);
            patchCrc = crcWord(footer);
        }
        if (crcPrefix(ups, length - 4) != patchCrc)
            throw new IOException("Parche UPS dañado: no coincide su CRC32.");

        Path staged = null;
        final int targetLength;
        try {
            try (CheckedInputStream patchIn = checked(ups)) {
                Body body = new Body(patchIn, length - 12);
                if (body.take() != 'U' || body.take() != 'P' || body.take() != 'S' || body.take() != '1')
                    throw new IOException("Firma UPS1 no válida.");
                final int baseLength = body.number(MAX_ROM, "Tamaño de origen UPS supera 32 MiB.");
                targetLength = body.number(MAX_ROM, "Resultado UPS supera 32 MiB.");
                if (baseLength < MIN_ROM || targetLength < MIN_ROM)
                    throw new IOException("Los tamaños UPS no corresponden a una ROM de al menos 192 bytes.");
                final long actual = crcPrefix(src, sourceLength);
                if (sourceLength != baseLength || actual != sourceCrc) {
                    if (sourceLength == targetLength && actual == targetCrc)
                        throw new IOException("Esta ROM ya coincide con el resultado del parche UPS. No se revirtió.");
                    throw new IOException(String.format(Locale.ROOT,
                            "El parche UPS requiere otra revisión: esperaba %d bytes/CRC32 %08X, encontré %d bytes/CRC32 %08X.",
                            baseLength, sourceCrc, sourceLength, actual));
                }

                staged = Files.createTempFile(dst.getParent(), ".ups-", ".tmp");
                try (CheckedInputStream base = checked(src);
                     CheckedOutputStream result = new CheckedOutputStream(
                             new BufferedOutputStream(Files.newOutputStream(staged), BUFFER), new CRC32())) {
                    Merge merge = new Merge(base, result, baseLength, targetLength);
                    byte[] masks = new byte[BUFFER];
                    while (body.more()) {
                        cancellation();
                        int delta = body.number(merge.limit - merge.cursor, "Desplazamiento UPS fuera de rango.");
                        merge.emit(delta, null);
                        if (merge.cursor >= merge.limit)
                            throw new IOException("Bloque XOR UPS fuera del rango conceptual.");
                        int used = 0;
                        boolean nonempty = false;
                        for (;;) {
                            int mask = body.take();
                            if (mask == 0) {
                                if (!nonempty) throw new IOException("Bloque XOR UPS vacío.");
                                merge.emit(used, masks);
                                // The final terminator can occupy one conceptual zero past
                                // both real EOFs. It is never an extra destination byte.
                                if (merge.cursor == merge.limit) merge.cursor++;
                                else merge.emit(1, null);
                                break;
                            }
                            if (used >= merge.limit - merge.cursor)
                                throw new IOException("Datos XOR UPS fuera del rango conceptual.");
                            masks[used++] = (byte) mask;
                            nonempty = true;
                            if (used == masks.length) {
                                merge.emit(used, masks);
                                used = 0;
                            }
                        }
                    }
                    if (merge.cursor < merge.limit) merge.emit(merge.limit - merge.cursor, null);
                    if (base.read() != -1 || base.getChecksum().getValue() != sourceCrc)
                        throw new IOException("La ROM base cambió durante el parche.");
                    if (result.getChecksum().getValue() != targetCrc)
                        throw new IOException("El resultado UPS no coincide con su CRC32.");

                    // The stream also authenticates the exact body just applied, not
                    // merely the initial preflight pass over a mutable input file.
                    if (crcWord(patchIn) != sourceCrc || crcWord(patchIn) != targetCrc ||
                            patchIn.getChecksum().getValue() != patchCrc ||
                            crcWord(patchIn) != patchCrc || patchIn.read() != -1)
                        throw new IOException("El parche UPS cambió durante la aplicación.");
                }
            }
            cancellation();
            if (Files.size(staged) != targetLength)
                throw new IOException("Longitud de resultado UPS inesperada.");
            Files.move(staged, dst, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            staged = null;
        } finally {
            if (staged != null) Files.deleteIfExists(staged);
        }
    }

    private static boolean same(File a, File b) throws IOException {
        return a.getCanonicalFile().equals(b.getCanonicalFile()) ||
                Files.exists(b.toPath()) && Files.isSameFile(a.toPath(), b.toPath());
    }

    private static void cancellation() throws InterruptedIOException {
        if (Thread.currentThread().isInterrupted())
            throw new InterruptedIOException("Aplicación UPS cancelada.");
    }

    private static CheckedInputStream checked(Path path) throws IOException {
        return new CheckedInputStream(
                new BufferedInputStream(Files.newInputStream(path), BUFFER), new CRC32());
    }

    private static long crcPrefix(Path path, long size) throws IOException {
        CRC32 crc = new CRC32();
        byte[] bytes = new byte[BUFFER];
        try (InputStream input = new BufferedInputStream(Files.newInputStream(path), BUFFER)) {
            for (long left = size; left > 0;) {
                cancellation();
                int count = input.read(bytes, 0, (int) Math.min(left, bytes.length));
                if (count <= 0) throw new EOFException("Archivo UPS o ROM truncado.");
                crc.update(bytes, 0, count);
                left -= count;
            }
        }
        return crc.getValue();
    }

    private static long crcWord(RandomAccessFile file) throws IOException {
        return Integer.toUnsignedLong(Integer.reverseBytes(file.readInt()));
    }

    private static long crcWord(InputStream input) throws IOException {
        long value = 0;
        for (int shift = 0; shift < 32; shift += 8) {
            int b = input.read();
            if (b < 0) throw new EOFException("Pie de parche UPS truncado.");
            value |= (long)b << shift;
        }
        return value;
    }

    private static final class Body {
        private final InputStream in;
        private long left;
        Body(InputStream in, long length) { this.in = in; this.left = length; }
        boolean more() { return left != 0; }
        int take() throws IOException {
            if (!more()) throw new EOFException("Cuerpo UPS truncado antes del pie.");
            int b = in.read();
            if (b < 0) throw new EOFException("Cuerpo UPS truncado.");
            --left;
            return b;
        }
        int number(int maximum, String error) throws IOException {
            if (maximum < 0) throw new IOException(error);
            long value = 0;
            long weight = 1;
            for (;;) {
                int b = take();
                long limb = (b & 127) * weight;
                if (limb > maximum - value) throw new IOException(error);
                value += limb;
                if ((b & 128) != 0) return (int)value;
                if (weight > (maximum - value) / 128) throw new IOException(error);
                weight *= 128;
                value += weight;
            }
        }
    }

    private static final class Merge {
        final InputStream input;
        final CheckedOutputStream output;
        final int from, to, limit;
        final byte[] bytes = new byte[BUFFER];
        int cursor;

        Merge(InputStream input, CheckedOutputStream output, int from, int to) {
            this.input = input; this.output = output;
            this.from = from; this.to = to; this.limit = Math.max(from, to);
        }

        void emit(int count, byte[] masks) throws IOException {
            if (count < 0 || count > limit - cursor) throw new IOException("Posición UPS fuera de rango.");
            int maskPos = 0;
            while (count != 0) {
                cancellation();
                int n = Math.min(count, bytes.length);
                int real = Math.min(n, Math.max(0, from - cursor));
                int k = 0;
                while (k < real) {
                    int got = input.read(bytes, k, real - k);
                    if (got <= 0) throw new EOFException("La ROM base se truncó.");
                    k += got;
                }
                Arrays.fill(bytes, real, n, (byte) 0);
                if (masks != null)
                    for (int i = 0; i < n; i++) bytes[i] ^= masks[maskPos + i];
                int written = Math.min(n, Math.max(0, to - cursor));
                // Correct UPS XORs represent the shorter target's conceptual tail
                // as zero. A target CRC cannot catch bad bytes in this discarded tail.
                for (int i = written; i < n; i++)
                    if (bytes[i] != 0)
                        throw new IOException("La cola conceptual UPS del resultado no es cero.");
                if (written != 0) output.write(bytes, 0, written);
                cursor += n;
                count -= n;
                maskPos += n;
            }
        }
    }
}
