package app.gbamaker.maker;

import java.io.IOException;
import java.io.InputStream;
import java.util.Arrays;

/** The pre-decoder limit and SAF stream ownership can run without Android. */
public final class GameArtworkBoundsTest {
    private static final class Provider extends InputStream {
        int remaining;
        int consumed;
        boolean closed;
        boolean zeroFirst;
        Provider(int bytes, boolean zeroFirst) { remaining=bytes; this.zeroFirst=zeroFirst; }
        @Override public int read() {
            if (remaining == 0) return -1;
            remaining--;
            consumed++;
            return 0;
        }
        @Override public int read(byte[] buffer, int offset, int len) {
            if (zeroFirst) {
                zeroFirst=false;
                return 0;
            }
            if (remaining == 0) return -1;
            int n=Math.min(remaining,len);
            Arrays.fill(buffer,offset,offset+n,(byte)0);
            remaining-=n;
            consumed+=n;
            return n;
        }
        @Override public void close() { closed=true; }
    }

    private static void rejects(InputStream stream,String text) throws Exception {
        try {
            GameArtwork.fromImage(stream);
            throw new AssertionError("Expected failure: "+text);
        } catch (IOException e) {
            if (!e.getMessage().contains(text)) throw new AssertionError(e);
        }
    }

    public static void main(String[] args) throws Exception {
        rejects(null,"Unable to open");
        Provider empty=new Provider(0,true);
        rejects(empty,"image is empty");
        if (empty.closed) throw new AssertionError("Empty caller stream closed");
        final int partial=8*1024*1024+1;
        Provider large=new Provider(partial+8192,true);
        rejects(large,"8 MiB input limit");
        if (large.closed || large.consumed!=partial) throw new AssertionError("Wrong bounded stream lifecycle");
        System.out.println("PASS Maker artwork SAF input byte cap and stream custody (host before Android decoder)");
    }
}
