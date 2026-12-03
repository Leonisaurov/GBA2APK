package com.gba2apk.game;

import java.io.*;
import java.nio.channels.Channels;
import java.nio.channels.FileChannel;
import java.nio.channels.FileLock;
import java.nio.file.*;
import java.nio.file.attribute.BasicFileAttributes;
import java.security.DigestInputStream;
import java.security.DigestOutputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Locale;
import java.util.Objects;

/** Opaque save-state envelope. No CPU capture, restore, or cartridge-save operations. */
final class InstantSlots {
    static final int COUNT=3,MAX_PAYLOAD=8*1024*1024;
    private static final long MAGIC=0x4742414953544154L; // GBAISTAT
    private static final int ENVELOPE=1,DIGEST_BYTES=32;
    // FileLock implementations reject overlapping same-process locks instead of queuing.
    private static final Object PROCESS_LOCK=new Object();
    private final Path parent, namespace;
    private final byte[] cartridge;
    private final int schema;

    InstantSlots(Path privateDirectory,String sha256,int schema){
        if(schema<=0||sha256==null||!sha256.matches("[a-fA-F0-9]{64}"))
            throw new IllegalArgumentException("Identidad o versión de estado inválida");
        parent=privateDirectory.toAbsolutePath().normalize();
        String key=sha256.toLowerCase(Locale.ROOT);
        namespace=parent.resolve("instant-states").resolve(key);
        cartridge=new byte[DIGEST_BYTES];
        for(int i=0;i<cartridge.length;i++)
            cartridge[i]=(byte)Integer.parseInt(key.substring(2*i,2*i+2),16);
        this.schema=schema;
    }

    static final class Loaded {
        final boolean recovered;
        private final byte[] bytes;
        private Loaded(byte[] bytes,boolean recovered){this.bytes=bytes;this.recovered=recovered;}
        byte[] payload(){return bytes.clone();}
    }
    static final class CorruptSlotException extends IOException {
        CorruptSlotException(String detail){super(detail);}
    }
    static final class IncompatibleSlotException extends IOException {
        IncompatibleSlotException(String detail){super(detail);}
    }
    private interface Operation<T>{ T run(Path current,Path previous)throws IOException; }

    // A decoder validates a candidate into scratch data only. Callers must
    // acquire an offline frame-boundary lease before applying a result.
    // Only corrupt data permits trying the previous generation. Identical
    // envelopes can still contain state for incompatible generated code.
    interface PayloadDecoder<T>{ T decode(byte[] payload)throws IOException; }

    static final class Decoded<T> {
        final T value;
        final boolean recovered;
        private Decoded(T value,boolean recovered){
            this.value=Objects.requireNonNull(value,"decoded state");
            this.recovered=recovered;
        }
    }

    Loaded load(int slot)throws IOException{
        Decoded<byte[]> decoded=loadValidated(slot,payload->payload);
        return decoded==null?null:new Loaded(decoded.value,decoded.recovered);
    }

    <T> Decoded<T> loadValidated(int slot,PayloadDecoder<T> decoder)throws IOException{
        Objects.requireNonNull(decoder,"decoder");
        return locked(slot,new Operation<Decoded<T>>(){public Decoded<T> run(Path current,Path previous)throws IOException{
            CorruptSlotException damaged=null;
            try{
                byte[] payload=read(current,slot);
                if(payload!=null)return new Decoded<>(decoder.decode(payload),false);
            }catch(CorruptSlotException failure){damaged=failure;}
            try{
                byte[] payload=read(previous,slot);
                if(payload!=null)return new Decoded<>(decoder.decode(payload),true);
            }catch(CorruptSlotException failure){
                if(damaged==null)throw failure;
                if(damaged!=failure)damaged.addSuppressed(failure);
            }
            if(damaged!=null)throw damaged;
            return null;
        }});
    }

    void save(int slot,byte[] payload)throws IOException{
        saveInternal(slot,payload,null);
    }

    // An inner-invalid primary must not displace an older decodable backup.
    // Incompatible state is left untouched rather than silently downgraded.
    void saveValidated(int slot,byte[] payload,PayloadDecoder<?> decoder)throws IOException{
        saveInternal(slot,payload,Objects.requireNonNull(decoder,"decoder"));
    }

    private static void validatePayload(byte[] payload,PayloadDecoder<?> decoder)throws IOException{
        if(payload!=null&&decoder!=null)Objects.requireNonNull(decoder.decode(payload.clone()),"decoded state");
    }

    private void saveInternal(int slot,byte[] payload,PayloadDecoder<?> decoder)throws IOException{
        checkSlot(slot);
        if(payload==null||payload.length==0||payload.length>MAX_PAYLOAD)
            throw new IllegalArgumentException("Tamaño de estado instantáneo inválido");
        final byte[] next=payload.clone();
        validatePayload(next,decoder);
        locked(slot,new Operation<Void>(){public Void run(Path current,Path previous)throws IOException{
            byte[] prior;
            try{prior=read(current,slot);validatePayload(prior,decoder);}
            catch(CorruptSlotException damaged){prior=null;}
            if(prior==null){
                // Protect a valid backup, including one needing a newer or different reader.
                try{validatePayload(read(previous,slot),decoder);}
                catch(CorruptSlotException damaged){/* keep it intact */}
            }
            Path staging=stage(slot,next);
            try{
                if(prior!=null){
                    Path backup=stage(slot,prior);
                    try{publish(backup,previous);}finally{Files.deleteIfExists(backup);}
                }
                publish(staging,current);
            }finally{Files.deleteIfExists(staging);}
            return null;
        }});
    }

    private static void checkSlot(int slot){
        if(slot<1||slot>COUNT)throw new IllegalArgumentException("Slot fuera de 1–3");
    }
    private <T> T locked(int slot,Operation<T> op)throws IOException{
        checkSlot(slot);
        synchronized(PROCESS_LOCK){
            ensureDirectory(namespace.getParent());
            ensureDirectory(namespace);
            String stem="slot-"+slot;
            try(FileChannel lock=FileChannel.open(namespace.resolve(stem+".lock"),StandardOpenOption.CREATE,
                    StandardOpenOption.WRITE,LinkOption.NOFOLLOW_LINKS);
                FileLock permit=lock.lock()){
                return op.run(namespace.resolve(stem+".state"),namespace.resolve(stem+".previous"));
            }
        }
    }
    private static void ensureDirectory(Path dir)throws IOException{
        try{Files.createDirectory(dir);syncDirectory(dir.getParent());}
        catch(FileAlreadyExistsException exists){
            if(!Files.isDirectory(dir,LinkOption.NOFOLLOW_LINKS))
                throw new IOException("Directorio de estados inválido",exists);
        }
    }

    private byte[] read(Path path,int slot)throws IOException{
        MessageDigest digest=sha256();
        try(InputStream file=openGeneration(path);
            DigestInputStream hashed=new DigestInputStream(new BufferedInputStream(file),digest);
            DataInputStream in=new DataInputStream(hashed)){
            if(in.readLong()!=MAGIC)throw new CorruptSlotException("Cabecera de estado inválida");
            int envelope=in.readInt(),storedSchema=in.readInt(),storedSlot=in.readInt();
            byte[] sha=new byte[DIGEST_BYTES];in.readFully(sha);
            int size=in.readInt();
            if(size<=0||size>MAX_PAYLOAD)throw new CorruptSlotException("Tamaño de estado inválido");
            byte[] payload=new byte[size];in.readFully(payload);
            hashed.on(false);
            byte[] expected=new byte[DIGEST_BYTES];in.readFully(expected);
            if(in.read()!=-1||!MessageDigest.isEqual(expected,digest.digest()))
                throw new CorruptSlotException("El hash o el tamaño del estado no coincide");
            if(envelope!=ENVELOPE||storedSchema!=schema)
                throw new IncompatibleSlotException("Versión de estado no compatible");
            if(storedSlot!=slot||!MessageDigest.isEqual(cartridge,sha))
                throw new IncompatibleSlotException("El estado pertenece a otro slot o cartucho");
            return payload;
        }catch(NoSuchFileException absent){return null;}
        catch(EOFException truncated){throw new CorruptSlotException("Estado truncado");}
    }
    private static InputStream openGeneration(Path path)throws IOException{
        if(!Files.readAttributes(path,BasicFileAttributes.class,LinkOption.NOFOLLOW_LINKS).isRegularFile())
            throw new IOException("La generación debe ser un archivo normal");
        return Files.newInputStream(path,LinkOption.NOFOLLOW_LINKS);
    }
    private Path stage(int slot,byte[] payload)throws IOException{
        Path temp=Files.createTempFile(namespace,".slot-"+slot+"-",".tmp");
        boolean complete=false;
        try{
            try(FileChannel body=FileChannel.open(temp,StandardOpenOption.WRITE,LinkOption.NOFOLLOW_LINKS);
                DigestOutputStream hashed=new DigestOutputStream(new BufferedOutputStream(Channels.newOutputStream(body)),sha256());
                DataOutputStream out=new DataOutputStream(hashed)){
                out.writeLong(MAGIC);out.writeInt(ENVELOPE);out.writeInt(schema);out.writeInt(slot);
                out.write(cartridge);out.writeInt(payload.length);out.write(payload);
                byte[] digest=hashed.getMessageDigest().digest();hashed.on(false);
                out.write(digest);out.flush();body.force(true);
            }
            complete=true;return temp;
        }finally{if(!complete)Files.deleteIfExists(temp);}
    }
    private static void publish(Path staging,Path target)throws IOException{
        // If the directory does not support atomic replacement, fail instead of truncating the old state.
        Files.move(staging,target,StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
        syncDirectory(target.getParent());
    }
    private static void syncDirectory(Path directory)throws IOException{
        try(FileChannel dir=FileChannel.open(directory,StandardOpenOption.READ)){dir.force(true);}
    }
    private static MessageDigest sha256(){
        try{return MessageDigest.getInstance("SHA-256");}
        catch(NoSuchAlgorithmException impossible){throw new AssertionError(impossible);}
    }
}
