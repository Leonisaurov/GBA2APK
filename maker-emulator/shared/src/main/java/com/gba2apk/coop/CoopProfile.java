package com.gba2apk.coop;

import java.io.EOFException;
import java.io.File;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.math.BigInteger;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.MessageDigest;
import java.security.PublicKey;
import java.security.Signature;
import java.security.spec.X509EncodedKeySpec;
import java.util.Arrays;
import java.util.zip.CRC32;

/** A signed local admission record. No ROM, BPS, trust key or per-title hash is bundled here. */
public final class CoopProfile {
    public static final String ASSET="assets/coop-profile.v1";
    public static final int ABI=4, CHAT_ABI=7;
    public static final int MAX_PROFILE_BYTES=185;
    private static final int PAYLOAD=112, SHA=32, MAX_ROM=32*1024*1024, MIN_ROM=192;
    private static final long MAX_PATCH=128L*1024*1024;
    private static final byte[] DOMAIN="GBA2APK/COOP-PROFILE/V1\0".getBytes(StandardCharsets.US_ASCII);
    private static final byte[] MAGIC={'G','C','P','R'};
    // DER SubjectPublicKeyInfo: id-ecPublicKey, prime256v1, uncompressed SEC1 key (64 coordinates).
    private static final byte[] P256_SPKI=hex("3059301306072a8648ce3d020106082a8648ce3d03010703420004");
    private static final BigInteger P256_N=new BigInteger("ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551",16);
    private CoopProfile(){}

    /** Only the verifier can create this capability; returned byte arrays are copies. */
    public static final class VerifiedCoopProfile {
        private final byte[] record, stock, patch, rom, id;
        private final int stockSize, romSize;
        private VerifiedCoopProfile(byte[] record, int stockSize, int romSize, byte[] id) {
            this.record=record;this.stockSize=stockSize;this.romSize=romSize;this.id=id;
            stock=Arrays.copyOfRange(record,16,48);
            patch=Arrays.copyOfRange(record,48,80);
            rom=Arrays.copyOfRange(record,80,112);
        }
        public int abi(){return record[5]&255;}
        public boolean chatCapable(){return abi()==CHAT_ABI;}
        public int romSize(){return romSize;}
        public byte[] romSha256(){return rom.clone();}
        /** Same signed payload implies the same ID, even with a different valid ECDSA signature. */
        public byte[] profileDigest(){return id.clone();}
    }

    public static final class Verifier {
        private final PublicKey key;
        /** Construct with the shipped adapter's fixed trust anchor, never with imported/network data. */
        public Verifier(byte[] pinnedSpki)throws GeneralSecurityException{
            if(pinnedSpki==null||pinnedSpki.length!=P256_SPKI.length+64||!hasPrefix(pinnedSpki,P256_SPKI))
                throw new GeneralSecurityException("Expected canonical P-256 authority");
            byte[] pin=pinnedSpki.clone();
            if(!hasPrefix(pin,P256_SPKI))throw new GeneralSecurityException("Invalid public key");
            key=KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(pin));
        }

        /**
         * Optional BPS enrollment. After ordinary BPS application into app-private,
         * immutable-during-use staging, compare measured SHA-256 and sizes of both
         * staged ROMs. A standard BPS without GCPR stays ordinary (returns null).
         * A recognized but bad record is refused, not retried as enrolled.
         */
        public byte[] admitBuilt(File file,byte[] stockSha,long stockSize,byte[] outSha,long outSize)throws IOException{
            try(RandomAccessFile in=new RandomAccessFile(file,"r")){
                long n=in.length();
                if(n<19||n>MAX_PATCH||in.readInt()!=0x42505331)throw new IOException("Invalid BPS1 envelope");
                long source=number(in,n-12,MAX_ROM), output=number(in,n-12,MAX_ROM);
                long metadataStart=in.getFilePointer();
                long metadataBytes=number(in,n-12,n);
                long bodyStart=in.getFilePointer()+metadataBytes;
                if(bodyStart>n-12)throw new IOException("BPS metadata outside the body");
                if(metadataBytes<MAGIC.length||in.readInt()!=0x47435052)return null;
                if(metadataBytes>MAX_PROFILE_BYTES||metadataBytes<PAYLOAD+9)
                    throw new IOException("Invalid co-op metadata length");
                byte[] record=new byte[(int)metadataBytes];
                in.seek(bodyStart-metadataBytes);
                in.readFully(record);
                VerifiedCoopProfile p=checkRecord(record);
                if(p.stockSize!=stockSize||p.romSize!=outSize||source!=stockSize||output!=outSize||
                    !matches(stockSha,p.stock)||!matches(outSha,p.rom))
                    throw new IOException("Co-op profile does not match the measured build");
                BpsDigest actual=bpsDigest(in,n,metadataStart,bodyStart);
                // Tie inspected metadata to the same read used to check the outer CRC.
                if(!matches(actual.canonical,p.patch)||!matches(actual.metadata,shaOf(record)))
                    throw new IOException("Co-op profile does not match this BPS");
                return p.record.clone();
            } catch(GeneralSecurityException denied){
                throw new IOException("Co-op profile signature cannot be verified",denied);
            }
        }
        public byte[] verify(File file,byte[] stockSha,long stockSize,byte[] outSha,long outSize)throws IOException{
            return admitBuilt(file,stockSha,stockSize,outSha,outSize);
        }

        /** Player checks its independently measured staged ROM; no BPS or base ROM needed. */
        public VerifiedCoopProfile parseVerified(byte[] record,byte[] actualRomSha,long actualRomSize)throws IOException{
            try {
                VerifiedCoopProfile p=checkRecord(record);
                if(p.romSize!=actualRomSize||!matches(actualRomSha,p.rom))
                    throw new IOException("Co-op profile does not match the loaded ROM");
                return p;
            } catch(GeneralSecurityException denied){
                throw new IOException("Co-op profile signature cannot be verified",denied);
            }
        }

        private VerifiedCoopProfile checkRecord(byte[] untrusted)throws IOException,GeneralSecurityException{
            if(untrusted==null||untrusted.length<PAYLOAD+9||untrusted.length>MAX_PROFILE_BYTES)
                throw new IOException("Invalid co-op profile length");
            byte[] record=untrusted.clone();
            if(!hasPrefix(record,MAGIC)||record[4]!=1||(record[5]!=ABI&&record[5]!=CHAT_ABI)||record[6]!=0||record[7]!=0)
                throw new IOException("Unsupported co-op profile or mailbox ABI");
            ByteBuffer fields=ByteBuffer.wrap(record);
            int stockSize=fields.getInt(8),romSize=fields.getInt(12),sigLen=record[PAYLOAD]&255;
            if(stockSize<MIN_ROM||stockSize>MAX_ROM||romSize<MIN_ROM||romSize>MAX_ROM||
                sigLen!=record.length-(PAYLOAD+1))throw new IOException("Invalid co-op profile fields");
            // Verify a strict, short DER ECDSA SEQUENCE; no trailing fields, overlong scalars or integer sign ambiguity.
            if(!canonicalSignature(record,PAYLOAD+1,sigLen))throw new IOException("Noncanonical co-op signature");
            Signature ecdsa=Signature.getInstance("SHA256withECDSA");
            ecdsa.initVerify(key);
            ecdsa.update(DOMAIN);
            ecdsa.update(record,0,PAYLOAD);
            if(!ecdsa.verify(record,PAYLOAD+1,sigLen))throw new IOException("Invalid co-op signature");
            MessageDigest id=MessageDigest.getInstance("SHA-256");
            id.update(DOMAIN);id.update(record,0,PAYLOAD);
            return new VerifiedCoopProfile(record,stockSize,romSize,id.digest());
        }
    }

    private static boolean hasPrefix(byte[] a,byte[] prefix){
        if(a.length<prefix.length)return false;
        for(int i=0;i<prefix.length;i++)if(a[i]!=prefix[i])return false;
        return true;
    }
    private static byte[] hex(String s){
        byte[] out=new byte[s.length()/2];
        for(int i=0;i<out.length;i++)out[i]=(byte)Integer.parseInt(s.substring(2*i,2*i+2),16);
        return out;
    }
    private static boolean matches(byte[] given, byte[] expected){
        return given!=null&&given.length==SHA&&MessageDigest.isEqual(given,expected);
    }
    private static byte[] shaOf(byte[] bytes)throws GeneralSecurityException{
        return MessageDigest.getInstance("SHA-256").digest(bytes);
    }

    private static boolean canonicalSignature(byte[] record,int start,int len){
        if(len<8||len>72||record[start]!=0x30||(record[start+1]&255)!=len-2)return false;
        int p=start+2,end=start+len;
        for(int i=0;i<2;i++){
            if(p+2>=end||record[p++]!=2)return false;
            int count=record[p++]&255;
            if(count<1||count>33||end-p<count||(record[p]&0x80)!=0||
                count>1&&record[p]==0&&(record[p+1]&0x80)==0)return false;
            BigInteger value=new BigInteger(1,Arrays.copyOfRange(record,p,p+count));
            if(value.signum()==0||value.compareTo(P256_N)>=0)return false;
            p+=count;
        }
        return p==end;
    }

    private static long number(RandomAccessFile in,long end,long max)throws IOException{
        long result=0, shift=1;
        // File/ROM limits are below 2^28; this bounds the decoder even on malicious headers.
        for(int i=0;i<5;i++){
            if(in.getFilePointer()>=end)throw new EOFException("Truncated BPS number");
            int b=in.readUnsignedByte();
            result+=(b&127)*shift;
            if(result>max)throw new IOException("BPS number out of range");
            if((b&128)!=0)return result;
            shift<<=7;result+=shift;
        }
        throw new IOException("Invalid BPS number");
    }

    private static final class BpsDigest {
        final byte[] canonical, metadata;
        BpsDigest(byte[] canonical,byte[] metadata){this.canonical=canonical;this.metadata=metadata;}
    }

    private static BpsDigest bpsDigest(RandomAccessFile in,long size,long metadataStart,long bodyStart)
        throws IOException,GeneralSecurityException{
        byte[] buf=new byte[64*1024];
        MessageDigest canonical=MessageDigest.getInstance("SHA-256"),meta=MessageDigest.getInstance("SHA-256");
        CRC32 crc=new CRC32();
        in.seek(0);
        digestChunk(in,metadataStart,buf,crc,canonical);
        long ignoredLen=number(in,bodyStart,MAX_PROFILE_BYTES); // inspect exact metadata length again before hashing
        long start=in.getFilePointer();
        if(ignoredLen!=bodyStart-start)throw new IOException("BPS metadata changed during verification");
        // Include raw metadata-length bytes in the outer CRC only.
        in.seek(metadataStart);
        digestChunk(in,start-metadataStart,buf,crc,null);
        digestChunk(in,ignoredLen,buf,crc,meta);
        digestChunk(in,size-4-bodyStart,buf,crc,canonical);
        long want=Integer.toUnsignedLong(Integer.reverseBytes(in.readInt()));
        if(in.getFilePointer()!=in.length()||crc.getValue()!=want)throw new IOException("Invalid BPS patch CRC");
        return new BpsDigest(canonical.digest(),meta.digest());
    }

    private static void digestChunk(RandomAccessFile in,long left,byte[] buf,CRC32 crc,MessageDigest md)throws IOException{
        while(left>0){
            int amount=(int)Math.min(left,buf.length);
            in.readFully(buf,0,amount);
            if(md!=null)md.update(buf,0,amount);
            crc.update(buf,0,amount);
            left-=amount;
        }
    }
}
