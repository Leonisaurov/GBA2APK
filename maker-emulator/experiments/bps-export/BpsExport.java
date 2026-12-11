package app.gbamaker.maker;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.zip.CRC32;
import java.util.zip.CheckedOutputStream;

/**
 * Offline host proof: same-offset BPS SourceRead and TargetRead only.
 * Synchronous local I/O: callers must run it off the Android UI thread.
 * Inputs are read only; use private staged inputs and a private destination.
 */
final class BpsExport {
    private static final int CHUNK=64*1024;
    private static final int MIN=192;
    private static final long MAX=32L*1024*1024;
    // Short equal islands are cheaper to retain as literals than to fragment.
    // A deterministic strategy; there is no attempt at global compression.
    private static final int MATCH_MIN=8;

    private BpsExport(){}

    static void write(Path original,Path modified,Path destination)throws IOException {
        Path out=destination.toAbsolutePath().normalize();
        if(!Files.isRegularFile(original)||!Files.isRegularFile(modified))
            throw new IOException("BPS inputs must be staged regular files");
        if((Files.exists(out)&&(Files.isSameFile(out,original)||Files.isSameFile(out,modified)))||
           out.equals(original.toAbsolutePath().normalize())||out.equals(modified.toAbsolutePath().normalize()))
            throw new IOException("BPS output aliases an input file");
        long sourceSize=size(original), targetSize=size(modified);
        Path temp=Files.createTempFile(out.getParent(),".maker-bps-export-",".part");
        Path replay=null;
        try{
            byte[] expected=encode(original,modified,temp,sourceSize,targetSize);
            replay=Files.createTempFile(out.getParent(),".maker-bps-reapply-",".part");
            BpsPatch.apply(original.toFile(),temp.toFile(),replay.toFile());
            // BPS uses CRC32, but this separate end-to-end check verifies the
            // produced ROM against a digest of the exact encoded target bytes.
            if(Files.size(replay)!=targetSize||!MessageDigest.isEqual(expected,sha256(replay)))
                throw new IOException("Verified replay differs from the encoded target");
            Files.delete(replay);replay=null;
            Files.move(temp,out,StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
        }finally{
            try{if(replay!=null)Files.deleteIfExists(replay);}
            finally{Files.deleteIfExists(temp);}
        }
    }

    private static long size(Path path)throws IOException{
        long n=Files.size(path);
        if(n<MIN||n>MAX)throw new IOException("BPS ROM size outside 192 bytes–32 MiB");
        return n;
    }

    private static byte[] encode(Path src,Path tgt,Path patch,long srcSize,long tgtSize)throws IOException {
        byte[] left=new byte[CHUNK],right=new byte[CHUNK];
        CRC32 sourceCrc=new CRC32(),targetCrc=new CRC32(),patchCrc=new CRC32();
        MessageDigest targetSha=digest();
        try(DataInputStream original=new DataInputStream(new BufferedInputStream(Files.newInputStream(src)));
            DataInputStream modified=new DataInputStream(new BufferedInputStream(Files.newInputStream(tgt)));
            OutputStream out=new CheckedOutputStream(new BufferedOutputStream(Files.newOutputStream(patch),CHUNK),patchCrc)){
            out.write(new byte[]{'B','P','S','1'});
            v(out,srcSize);v(out,tgtSize);v(out,0); // No title, paths or other metadata.
            long at=0, consumedSource=0;
            while(at<tgtSize){
                int n=(int)Math.min(CHUNK,tgtSize-at);
                int available=(int)Math.min(n,srcSize-consumedSource);
                original.readFully(left,0,available);
                modified.readFully(right,0,n);
                sourceCrc.update(left,0,available);
                targetCrc.update(right,0,n);targetSha.update(right,0,n);
                emitBlock(left,available,right,n,out);
                at+=n;consumedSource+=available;
            }
            // In the shrink case, BPS still authenticates the entire source.
            while(consumedSource<srcSize){
                int n=(int)Math.min(CHUNK,srcSize-consumedSource);
                original.readFully(left,0,n);
                sourceCrc.update(left,0,n);
                consumedSource+=n;
            }
            if(original.read()!=-1||modified.read()!=-1)
                throw new IOException("Input size changed while encoding BPS");
            little(out,sourceCrc.getValue());little(out,targetCrc.getValue());
            long checksum=patchCrc.getValue();
            little(out,checksum);
        }
        return targetSha.digest();
    }

    private static void emitBlock(byte[] source,int available,byte[] target,int count,OutputStream out)throws IOException{
        int at=0,literal=0;
        while(at<available){
            int start=at;
            while(at<available&&source[at]==target[at])at++;
            int length=at-start;
            if(length>=MATCH_MIN||(length>0&&start==0&&at==count)){
                emitLiteral(target,literal,start-literal,out);
                v(out,((long)length-1)<<2); // SourceRead at current target offset
                literal=at;
            }
            if(at<available)at++; // Consume one unequal byte.
        }
        emitLiteral(target,literal,count-literal,out);
    }

    private static void emitLiteral(byte[] target,int begin,int len,OutputStream out)throws IOException{
        if(len>0){
            v(out,(((long)len-1)<<2)|1);
            out.write(target,begin,len);
        }
    }

    private static void v(OutputStream out,long n)throws IOException{
        while(n>=128){out.write((int)(n&127));n=(n>>>7)-1;}
        out.write((int)n|128);
    }

    private static void little(OutputStream out,long n)throws IOException{
        for(int i=0;i<4;i++)out.write((int)(n>>>(8*i))&255);
    }

    private static MessageDigest digest(){
        try{return MessageDigest.getInstance("SHA-256");}
        catch(NoSuchAlgorithmException impossible){throw new AssertionError(impossible);}
    }

    private static byte[] sha256(Path file)throws IOException{
        MessageDigest sha=digest();byte[] chunk=new byte[CHUNK];
        try(BufferedInputStream in=new BufferedInputStream(Files.newInputStream(file))){
            for(int n;(n=in.read(chunk))!=-1;)sha.update(chunk,0,n);
        }
        return sha.digest();
    }
}
