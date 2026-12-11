package app.gbamaker.maker;

import java.io.*;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.Arrays;

/** Battle import metadata, separate from GCPR/ABI7 and the Player's own capability. */
final class PrivateBattleBps {
    static final int MAGIC=0x47425432; // GBT2, only in the BPS metadata field
    private static final byte[] DOMAIN="GBA2APK:private-battle-import:v1\0".getBytes(StandardCharsets.US_ASCII);
    private static final int MAX_META=256;
    static final class Layout {
        final long sourceSize, outputSize, prefixEnd, body, end;
        final byte[] metadata;
        final byte[] scriptDigest;
        Layout(long s,long o,long p,long b,long e,byte[] m,byte[] d) {
            sourceSize=s; outputSize=o; prefixEnd=p; body=b; end=e; metadata=m; scriptDigest=d;
        }
    }
    private PrivateBattleBps() {}
    /** Purpose selection uses bytes, never file names; no fallback once tagged. */
    static boolean tagged(File f)throws IOException {
        try(RandomAccessFile r=new RandomAccessFile(f,"r")) {
            long n=r.length();
            if(n<19 || r.readInt()!=0x42505331)return false;
            number(r,n-12); number(r,n-12);
            long metadata=number(r,n-12), start=r.getFilePointer();
            if(metadata<4 || start+metadata>n-12)return false;
            return r.readInt()==MAGIC;
        }
    }
    static Layout layout(File f)throws IOException,GeneralSecurityException {
        try(RandomAccessFile r=new RandomAccessFile(f,"r")) {
            long n=r.length();
            if(n<19 || n>128L*1024*1024 || r.readInt()!=0x42505331) throw new IOException("Expected BPS1");
            long source=number(r,n-12), out=number(r,n-12);
            if(source<192 || source>32L*1024*1024 || out<192 || out>32L*1024*1024)
                throw new IOException("Invalid BPS size");
            long prefix=r.getFilePointer(), metadata=number(r,n-12);
            long start=r.getFilePointer(), end=start+metadata;
            if(metadata>MAX_META || end>n-12) throw new IOException("Invalid battle BPS metadata");
            byte[] meta=new byte[(int)metadata]; r.readFully(meta);
            MessageDigest d=MessageDigest.getInstance("SHA-256");
            range(r,d,0,prefix); d.update((byte)0x80); range(r,d,end,n-4);
            return new Layout(source,out,prefix,end,n,meta,d.digest());
        }
    }
    static byte[] transcript(Layout l,byte[] source,byte[] target,byte[] runtime)
            throws GeneralSecurityException {
        return ByteBuffer.allocate(DOMAIN.length+8+128).put(DOMAIN)
            .putInt((int)l.sourceSize).putInt((int)l.outputSize)
            .put(source).put(l.scriptDigest).put(target)
            .put(MessageDigest.getInstance("SHA-256").digest(runtime)).array();
    }
    static byte[] admit(Layout l,byte[] source,byte[] target,PublicKey importSigner)
            throws IOException,GeneralSecurityException {
        if(l.metadata.length<6 || importSigner==null) throw new IOException("Missing battle BPS metadata");
        ByteBuffer m=ByteBuffer.wrap(l.metadata);
        if(m.getInt()!=MAGIC) throw new IOException("Not a battle BPS");
        int len=m.getShort()&65535;
        if(len<72 || len>136 || m.remaining()-len<8 || m.remaining()-len>72)
            throw new IOException("Invalid battle metadata lengths");
        byte[] cap=new byte[len], publisherSignature=new byte[m.remaining()-len];
        m.get(cap).get(publisherSignature);
        Signature verifier=Signature.getInstance("SHA256withECDSA");
        verifier.initVerify(importSigner); verifier.update(transcript(l,source,target,cap));
        if(!verifier.verify(publisherSignature)) throw new IOException("Battle BPS signature denied");
        return cap;
    }
    private static long number(RandomAccessFile r,long stop)throws IOException {
        long out=0, shift=1;
        for(int i=0;i<5;i++){
            if(r.getFilePointer()>=stop)break;
            int x=r.readUnsignedByte();
            out+=(x&127)*shift;
            if((x&128)!=0)return out;
            shift<<=7; out+=shift;
        }
        throw new IOException("Invalid BPS number");
    }
    private static void range(RandomAccessFile f,MessageDigest d,long at,long until)throws IOException {
        f.seek(at); byte[] buf=new byte[65536];
        while(at<until){
            int n=(int)Math.min(buf.length,until-at); f.readFully(buf,0,n);
            d.update(buf,0,n); at+=n;
        }
    }
}
