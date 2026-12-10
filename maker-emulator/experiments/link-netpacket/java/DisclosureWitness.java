package app.gbamaker.linkexperiment;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.zip.Inflater;

/** Parses only the known synthetic fixture's traffic. No payload is saved or printed. */
final class DisclosureWitness {
    private int state, save, encoding, used;
    private byte[] encoded, digest;

    private static void check(boolean ok) {
        if (!ok) throw new AssertionError("Synthetic replica did not match protocol contract");
    }
    void receive(byte[] packet) {
        ByteBuffer p=ByteBuffer.wrap(packet).order(ByteOrder.LITTLE_ENDIAN);
        check(packet.length>=32 && p.getInt(0)==0x32524c47 && p.getShort(4)==2);
        switch(p.getShort(6)) {
            case 4: { // Manifest
                check(encoded==null && packet.length==32+16+240);
                int m=32+16;
                state=p.getInt(m+32);
                save=p.getInt(m+40);
                encoding=p.get(m+25);
                int size=p.getInt(m+76);
                check(state==0x61000 && save==0x8000 && p.getInt(m+72)==state+save);
                check(size>0 && size<=0x82000 && (encoding==0 || encoding==1));
                encoded=new byte[size];
                digest=Arrays.copyOfRange(packet,m+208,m+240);
                break;
            }
            case 5: { // Chunk
                int offset=p.getInt(32+12),size=p.getInt(32+16);
                check(encoded!=null && offset==used && size>0 && size<=encoded.length-used && packet.length==56+size);
                System.arraycopy(packet,56,encoded,used,size);
                used+=size;
                break;
            }
            default:
                break;
        }
    }
    void finish(int player, boolean mismatch) throws Exception {
        if (mismatch) {
            check(encoded==null && used==0);
            return;
        }
        check(encoded!=null && used==encoded.length && MessageDigest.isEqual(MessageDigest.getInstance("SHA-256").digest(encoded),digest));
        byte[] decoded=encoded;
        try {
            if (encoding==1) {
                decoded=new byte[state+save];
                Inflater z=new Inflater();
                try {
                    z.setInput(encoded);
                    int n=z.inflate(decoded);
                    check(n==decoded.length && z.finished() && z.getRemaining()==0);
                } finally { z.end(); }
            }
            check(decoded.length==state+save);
            int own=player==0?0xa0:0xc1;
            for (int i=0;i<save;++i) check(decoded[state+i]==(byte)(i==23?own:i*71 ^ (i>>>8) ^ own));
            int marker=ByteBuffer.wrap(decoded).order(ByteOrder.LITTLE_ENDIAN).getInt(0x60000);
            check(marker==0x8a5f2ed3);
        } finally {
            Arrays.fill(decoded,(byte)0);
            Arrays.fill(encoded,(byte)0);
        }
    }
}
