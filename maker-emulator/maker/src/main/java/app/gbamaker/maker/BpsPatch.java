package app.gbamaker.maker;

import java.io.BufferedInputStream;
import java.io.EOFException;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.Locale;
import java.util.zip.CRC32;

/** Applies a BPS1 delta to privately staged GBA files; no changes to either input. */
public final class BpsPatch {
    private static final int MIN_ROM = 192;
    private static final int MAX_ROM = 32 * 1024 * 1024;
    private static final long MAX_PATCH = 128L * 1024 * 1024;
    private static final int CHUNK = 64 * 1024;
    private BpsPatch() {}

    public static void apply(File source, File patch, File output) throws IOException {
        Path sourcePath=source.toPath(), patchPath=patch.toPath(), finalPath=output.toPath().toAbsolutePath();
        if (output.getCanonicalFile().equals(source.getCanonicalFile())
                || output.getCanonicalFile().equals(patch.getCanonicalFile())
                || (Files.exists(finalPath) && (Files.isSameFile(finalPath,sourcePath)
                        || Files.isSameFile(finalPath,patchPath)))) {
            throw new IOException("El resultado BPS no puede sobrescribir un archivo de entrada");
        }
        long sourceSize=Files.size(sourcePath), patchSize=Files.size(patchPath);
        requireRom(sourceSize);
        if(patchSize<19 || patchSize>MAX_PATCH)throw new IOException("Tamaño del parche BPS no admitido");
        byte[] work=new byte[CHUNK];
        long bodyEnd=patchSize-12;
        long expectedSource,expectedTarget,expectedPatch;
        try(RandomAccessFile check=new RandomAccessFile(patch,"r")){
            check.seek(bodyEnd);
            expectedSource=littleCrc(check);
            expectedTarget=littleCrc(check);
            expectedPatch=littleCrc(check);
        }
        try(InputStream readable=new BufferedInputStream(new FileInputStream(patch))){
            long patchCrc=crc(readable,patchSize-4,work);
            if(patchCrc!=expectedPatch)throw mismatch("El parche BPS está dañado",expectedPatch,patchCrc);
        }

        Path staging=null;
        try(RandomAccessFile base=new RandomAccessFile(source,"r");
            Reader script=new Reader(new BufferedInputStream(new FileInputStream(patch)),bodyEnd)) {
            if(script.read()!=0x42 || script.read()!=0x50 || script.read()!=0x53 || script.read()!=0x31)
                throw new IOException("El archivo no es un parche BPS1");
            long declaredSource=script.number(MAX_ROM);
            long targetSize=script.number(MAX_ROM);
            requireRom(declaredSource);
            requireRom(targetSize);
            long realSource=crc(base,sourceSize,work);
            if(sourceSize!=declaredSource || realSource!=expectedSource){
                if(sourceSize==targetSize && realSource==expectedTarget)
                    throw new IOException("Esta ROM ya coincide con el resultado del parche BPS");
                throw new IOException("El parche BPS pide otra revisión de la ROM: tamaño "
                        +declaredSource+" y CRC32 "+hex(expectedSource)
                        +"; se recibió "+sourceSize+" y "+hex(realSource));
            }
            long metadataSize=script.number(script.remaining());
            while(metadataSize>0) {
                int n=(int)Math.min(metadataSize,work.length);
                script.read(work,n);
                metadataSize-=n;
            }

            staging=Files.createTempFile(finalPath.getParent(),".gba-bps-",".part");
            CRC32 targetCrc=new CRC32();
            try(RandomAccessFile out=new RandomAccessFile(staging.toFile(),"rw")) {
                long written=0, srcAt=0, tgtAt=0;
                while(script.remaining()>0){
                    long token=script.number(((targetSize-written)<<2)-1);
                    int action=(int)(token&3);
                    long length=(token>>>2)+1;
                    long from=0;
                    if(action==0) {from=written; requireRange(from,length,sourceSize);}
                    if(action==2) {
                        srcAt=offset(srcAt,script.number(MAX_ROM*2L+1));
                        from=srcAt;
                        requireRange(from,length,sourceSize);
                        srcAt+=length;
                    }
                    if(action==3) {
                        tgtAt=offset(tgtAt,script.number(MAX_ROM*2L+1));
                        from=tgtAt;
                        if(from>=written)throw new IOException("La copia BPS de destino apunta a datos aún no escritos");
                        tgtAt+=length;
                    }
                    while(length>0){
                        int n=(int)Math.min(length,work.length);
                        if(action==1)script.read(work,n);
                        else if(action!=3){
                            base.seek(from);base.readFully(work,0,n);
                        }else{
                            // Overlap is allowed. Read exactly the already emitted
                            // prefix, then repeat the same distances within this chunk.
                            int seed=(int)Math.min(n,written-from);
                            out.seek(from); out.readFully(work,0,seed);
                            for(int have=seed;have<n;){
                                int extra=Math.min(have,n-have);
                                System.arraycopy(work,0,work,have,extra);
                                have+=extra;
                            }
                        }
                        out.seek(written); out.write(work,0,n);
                        targetCrc.update(work,0,n);
                        written+=n; from+=n; length-=n;
                    }
                }
                if(written!=targetSize)throw new IOException("El parche BPS no produjo el tamaño declarado");
                if(targetCrc.getValue()!=expectedTarget)
                    throw mismatch("La ROM producida por BPS no coincide",expectedTarget,targetCrc.getValue());
                out.getFD().sync();
            }
            Files.move(staging,finalPath,StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
            staging=null;
        }catch(EOFException e){
            throw new IOException("El parche BPS o la ROM están truncados",e);
        }finally{
            if(staging!=null)Files.deleteIfExists(staging);
        }
    }

    private static void requireRom(long size)throws IOException{
        if(size<MIN_ROM || size>MAX_ROM)throw new IOException("La ROM BPS debe medir entre 192 bytes y 32 MiB");
    }
    private static void requireRange(long offset,long length,long size)throws IOException{
        if(offset<0 || offset>size || length>size-offset)
            throw new IOException("La copia BPS sale de los límites de la ROM de origen");
    }
    private static long offset(long previous,long value)throws IOException{
        long result=previous+((value&1)==0?(value>>>1):-(value>>>1));
        if(result<0 || result>MAX_ROM)throw new IOException("Desplazamiento BPS fuera de rango");
        return result;
    }
    private static String hex(long n){return String.format(Locale.ROOT,"%08X",n);}
    private static IOException mismatch(String reason,long want,long got){
        return new IOException(reason+": CRC32 esperado "+hex(want)+", se obtuvo "+hex(got));
    }
    private static long littleCrc(RandomAccessFile f)throws IOException{
        return ((long)f.readUnsignedByte())|((long)f.readUnsignedByte()<<8)
                |((long)f.readUnsignedByte()<<16)|((long)f.readUnsignedByte()<<24);
    }
    private static long crc(InputStream in,long total,byte[] work)throws IOException{
        CRC32 c=new CRC32();
        while(total>0){
            int n=in.read(work,0,(int)Math.min(total,work.length));
            if(n<=0)throw new EOFException();
            c.update(work,0,n); total-=n;
        }
        return c.getValue();
    }
    private static long crc(RandomAccessFile in,long total,byte[] work)throws IOException{
        CRC32 c=new CRC32();
        in.seek(0);
        while(total>0){
            int n=(int)Math.min(total,work.length);
            in.readFully(work,0,n);
            c.update(work,0,n); total-=n;
        }
        return c.getValue();
    }
    private static final class Reader implements AutoCloseable{
        final InputStream in;
        long remaining;
        Reader(InputStream in,long remaining){this.in=in;this.remaining=remaining;}
        long remaining(){return remaining;}
        int read()throws IOException{
            if(remaining==0)throw new EOFException();
            int b=in.read();
            if(b<0)throw new EOFException();
            remaining--;
            return b;
        }
        void read(byte[] dst,int length)throws IOException{
            if(length>remaining)throw new EOFException();
            int copied=0;
            while(copied<length){
                int n=in.read(dst,copied,length-copied);
                if(n<=0)throw new EOFException();
                copied+=n;
            }
            remaining-=length;
        }
        // BPS's biased base-128 variable-length encoding, not LEB128.
        long number(long max)throws IOException{
            long value=0, shift=1;
            while(true){
                int b=read(), digit=b&127;
                if(max<value || digit>(max-value)/shift)throw new IOException("Valor BPS fuera de rango");
                value+=digit*shift;
                if((b&128)!=0)return value;
                if(shift>(max-value)/128)throw new IOException("Valor BPS fuera de rango");
                shift*=128;
                value+=shift;
            }
        }
        @Override public void close()throws IOException{in.close();}
    }
}
