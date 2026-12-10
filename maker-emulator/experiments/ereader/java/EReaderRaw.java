package com.gitsnup.mgbaandroid;
import java.io.IOException;
import java.io.InputStream;
import java.util.Arrays;

/** Complete raw dot-code framing only, not guest-level card integrity. */
final class EReaderRaw {
    static final int SHORT=18*104, LONG=28*104;
    private EReaderRaw() {}
    static byte[] read(InputStream in) throws IOException {
        if (in==null) throw new IOException("No se pudo abrir la tarjeta");
        byte[] bounded=new byte[LONG+1];
        int count=0;
        while (count<bounded.length) {
            int n=in.read(bounded,count,bounded.length-count);
            if (n<0) break;
            if (n==0) {
                int one=in.read();
                if (one<0) break;
                bounded[count++]=(byte)one;
            } else count+=n;
        }
        if (count!=SHORT && count!=LONG)
            throw new IOException("Usa una tarjeta raw completa de 1872 o 2912 bytes");
        for (int i=1; i<count; i++) {
            if (bounded[i]!=bounded[0]) return Arrays.copyOf(bounded,count);
        }
        throw new IOException("La tarjeta raw no tiene datos");
    }
}
