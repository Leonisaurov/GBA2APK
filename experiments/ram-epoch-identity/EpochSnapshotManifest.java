package com.gba2apk.game;
import java.io.*;
import java.nio.file.*;
import java.security.MessageDigest;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.util.Arrays;

/** Standalone fixture checkpoint wrapper; not a published state format. */
final class EpochSnapshotManifest {
    static final String SCHEMA="synthetic-ram-epoch-snapshot-v1";
    private static final int MAX=32*1024*1024,TAG=32;
    private final byte[] key;
    EpochSnapshotManifest(byte[] key){
        if(key.length!=32)throw new IllegalArgumentException("snapshot signing key");
        this.key=key.clone();
    }
    private byte[] mac(byte[] data)throws Exception{
        Mac m=Mac.getInstance("HmacSHA256");
        m.init(new SecretKeySpec(key,"HmacSHA256"));return m.doFinal(data);
    }
    static byte[] captureLegacy(Game g)throws Exception{
        Path p=Files.createTempFile("epoch-legacy",".state");
        try{Headless.checkpointOutsideRaster(g,p,true);return Files.readAllBytes(p);}
        finally{Files.deleteIfExists(p);}
    }
    private static void legacyLoad(Game g,byte[] payload)throws Exception{
        Path p=Files.createTempFile("epoch-load",".state");
        try{Files.write(p,payload);Headless.checkpointOutsideRaster(g,p,false);}
        finally{Files.deleteIfExists(p);}
    }
    static void loadLegacyRevoked(Game g,byte[] payload)throws Exception{
        // Legacy has no active-bank field. Do not let a previously loaded
        // body's identity survive even a same-instance restore attempt.
        g.experimentalRamImage=0;g.experimentalRamSize=0;
        legacyLoad(g,payload);
    }
    private static void verifyEntry(Game g,int image)throws IOException{
        int key=g.R[15]|((g.CPSR&32)>>>5);
        if(key!=EpochBank.key(image)||(g.R[15]&1)!=0)
            throw new IOException("saved entry/ISA not owned by descriptor");
        try{g.requireStartupCode(EpochBank.key(image)&~1,EpochBank.size(image));}
        catch(IllegalStateException e){throw new IOException("prepared span invalid",e);}
    }
    byte[] capture(Game g)throws Exception{
        int id=g.experimentalRamImage;
        if(id<1||id>2||g.experimentalRamSize!=EpochBank.size(id))throw new IOException("missing live image");
        verifyEntry(g,id);
        return encode(SCHEMA,Program.ROM_SHA256,EpochBank.descriptor(id),id,captureLegacy(g));
    }
    // Package-local for diagnostic authenticated-invalid inputs. Real
    // callers must use capture(), which ties identity to owner state.
    byte[] encode(String version,String rom,String descriptor,int image,byte[] payload)throws Exception{
        if(payload.length>MAX)throw new IOException("oversize snapshot");
        ByteArrayOutputStream buf=new ByteArrayOutputStream();
        try(DataOutputStream out=new DataOutputStream(buf)){
            out.writeUTF(version);out.writeUTF(rom);out.writeUTF(descriptor);
            out.writeInt(image);out.writeInt(payload.length);out.write(payload);
        }
        byte[] header=buf.toByteArray(),tag=mac(header);
        buf.write(tag);return buf.toByteArray();
    }
    void restoreAuthenticated(Game live,byte[] envelope)throws Exception{
        if(envelope.length<=TAG||envelope.length>MAX+1024)throw new IOException("snapshot size");
        byte[] data=Arrays.copyOf(envelope,envelope.length-TAG);
        if(!MessageDigest.isEqual(mac(data),Arrays.copyOfRange(envelope,data.length,envelope.length)))
            throw new IOException("snapshot authentication");
        int image;byte[] payload;
        try(DataInputStream in=new DataInputStream(new ByteArrayInputStream(data))){
            if(!SCHEMA.equals(in.readUTF()))throw new IOException("snapshot schema");
            if(!Program.ROM_SHA256.equals(in.readUTF()))throw new IOException("snapshot ROM identity");
            String descriptor=in.readUTF();image=in.readInt();
            if(image<1||image>2||!EpochBank.descriptor(image).equals(descriptor))throw new IOException("snapshot bank descriptor");
            int n=in.readInt();
            if(n<=0||n>MAX||in.available()!=n)throw new IOException("snapshot payload length");
            payload=new byte[n];in.readFully(payload);
        }
        // Decode and validate on a disposable object, then replay the exact
        // authenticated bytes. Headless validates the entire payload before
        // assigning any fields. No state change occurs on invalid envelopes.
        Game staged=new Game(new byte[0]);legacyLoad(staged,payload);
        verifyEntry(staged,image);
        legacyLoad(live,payload);
        live.experimentalRamImage=image;live.experimentalRamSize=EpochBank.size(image);
    }
}
