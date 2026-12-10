package app.gbamaker.maker;

import java.io.IOException;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

final class PackageId {
    static final String TEMPLATE = "app.gbamaker.game.g0000000000000000";

    static String forDigest(byte[] digest) {
        if (digest.length != 32) throw new IllegalArgumentException("Expected SHA-256");
        StringBuilder v = new StringBuilder("app.gbamaker.game.g");
        for (int i = 0; i < 8; i++) v.append(String.format(Locale.ROOT, "%02x", digest[i] & 255));
        return v.toString();
    }

    // The pinned template has a literal ID in the manifest string pool and no
    // providers or generated class names based on the applicationId. Keep the
    // exact code-unit length, preserve every offset, and reject ambiguous input.
    static byte[] replace(byte[] input, String applicationId) throws IOException {
        if (!applicationId.matches("app\\.gbamaker\\.game\\.g[0-9a-f]{16}"))
            throw new IOException("Identificador de aplicación inválido");
        if (input.length < 8 || (input[0] & 255) != 3 || input[1] != 0)
            throw new IOException("Se esperaba un AndroidManifest.xml binario");
        byte[] result = input.clone();
        int replacements = 0;
        for (Charset charset : new Charset[]{StandardCharsets.UTF_8, StandardCharsets.UTF_16LE}) {
            byte[] before = TEMPLATE.getBytes(charset), after = applicationId.getBytes(charset);
            for (int i = 0; i <= input.length - before.length - (charset.equals(StandardCharsets.UTF_8)?1:2); i++) {
                int j = 0;
                while (j < before.length && input[i+j] == before[j]) j++;
                if (j != before.length || input[i+j] != 0 ||
                        (charset.equals(StandardCharsets.UTF_16LE) && input[i+j+1] != 0)) continue;
                System.arraycopy(after,0,result,i,after.length);
                replacements++;
                i += before.length-1;
            }
        }
        if (replacements != 1) throw new IOException("La plantilla debe contener un identificador único");
        return result;
    }
}
