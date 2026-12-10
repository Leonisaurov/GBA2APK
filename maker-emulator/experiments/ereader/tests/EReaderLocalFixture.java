package com.gitsnup.mgbaandroid;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.security.MessageDigest;

/** Lab only: expected SHA-256 comes from independent authoring, never the candidate file. */
final class EReaderLocalFixture {
    public static void main(String[] args) throws Exception {
        if (args.length != 3) throw new IllegalArgumentException("source expected-sha256 output");
        Path source = Paths.get(args[0]);
        byte[] raw;
        try (InputStream in = Files.newInputStream(source)) {
            raw = EReaderRaw.read(in);
        }
        StringBuilder digest = new StringBuilder();
        for (byte b : MessageDigest.getInstance("SHA-256").digest(raw))
            digest.append(String.format(java.util.Locale.ROOT, "%02x", b & 255));
        if (!digest.toString().equals(args[1])) throw new IOException("fixture SHA-256 mismatch");
        Files.write(Paths.get(args[2]), raw);
    }
}
