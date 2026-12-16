package com.gitsnup.mgbaandroid;

import java.io.*;
import java.nio.file.*;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.*;

/** Storage for raw public catalogs only; never stores runtime acceptance or enabled cheats. */
final class LibretroCatalogCache {
    private static final Object REFRESH_LOCK=new Object();
    private static final int VERSION=1, REVISION_LIMIT=1024, HEADER=4+4+32;
    private static final long COLLECTION_BUDGET=4L*1024*1024;
    private final File directory;
    private final LibretroCheatCatalog.Transport net;
    LibretroCatalogCache(File directory,LibretroCheatCatalog.Transport net){this.directory=directory;this.net=net;}
    static final class Snapshot {
        final LibretroCheatCatalog.Match match;
        final long checkedAtMillis;
        final byte[] raw;
        Snapshot(LibretroCheatCatalog.Match match,long checkedAtMillis,byte[] raw){
            this.match=match;this.checkedAtMillis=checkedAtMillis;this.raw=raw;
        }
    }
    private static String key(CheatIndex.Cart cart)throws IOException{
        if(cart==null||cart.sha==null||!cart.sha.matches("[a-f0-9]{64}")||
            cart.sha1==null||!cart.sha1.matches("[A-F0-9]{40}")||cart.code==null||!cart.code.matches("[A-Z0-9]{4}")||
            cart.size<192||cart.size>32*1024*1024||cart.rev<0||cart.rev>255||cart.crc<0||cart.crc>0xffffffffL)
            throw new IOException("Identidad de ROM no válida");
        return cart.sha+"-"+cart.sha1+"-"+cart.code+"-"+cart.rev+"-"+cart.size+"-"+cart.crc;
    }
    Snapshot read(CheatIndex.Cart cart)throws IOException{
        String id=key(cart);
        try(DataInputStream r=record("catalog-"+cart.sha,CheatCatalog.MAX_BYTES+4096)){
            if(!id.equals(r.readUTF()))return null;
            String revision=r.readUTF(),edition=readString(r),artifact=readString(r);
            long checked=r.readLong();
            byte[] raw=readBody(r,CheatCatalog.MAX_BYTES);
            if(r.available()!=0||!revision.matches("[a-f0-9]{40}")||
                checked<0 || (raw==null)!=(artifact==null) || (raw!=null&&edition==null))
                return null;
            return new Snapshot(LibretroCheatCatalog.fromArtifact(edition,revision,artifact,raw),checked,raw);
        }catch(IOException badCache){return null;}
    }
    Snapshot refresh(CheatIndex.Cart cart)throws IOException{
        // Only refreshes serialize; the fast disk-only read can run while a refresh is in flight.
        synchronized(REFRESH_LOCK){return refreshLocked(cart);}
    }
    private Snapshot refreshLocked(CheatIndex.Cart cart)throws IOException{
        String id=key(cart);
        Snapshot old=read(cart);
        Ref previous=readRef();
        String tag=previous==null?null:previous.etag;
        LibretroCheatCatalog.HttpResult ref=net.get(LibretroCheatCatalog.REF,LibretroCheatCatalog.REF_LIMIT,tag);
        String revision,etag;
        if(ref.status==304&&tag!=null){
            revision=previous.revision;
            etag=safeTag(ref.etag);
            if(etag==null)etag=tag;
        }else if(ref.status==200){
            revision=LibretroCheatCatalog.sourceRevision(ref.data);
            etag=safeTag(ref.etag);
        }else throw new IOException("No pude revalidar la revisión de Libretro");
        if(!sameRef(previous,revision,etag))try{saveRef(revision,etag);}catch(IOException ignored){}
        long now=System.currentTimeMillis();
        // Retry missing published collections on explicit refresh; a temporary
        // 404 must not stick until the ref changes. Keep definitive index misses.
        if(old!=null&&revision.equals(old.match.revision)&&
                (old.match.artifact!=null||old.match.edition==null)){
            Snapshot checked=new Snapshot(old.match,now,old.raw);
            try{saveSnapshot(cart.sha,id,checked);}catch(IOException ignored){}
            return checked;
        }
        final byte[][] raw={null};
        LibretroCheatCatalog.Match match=LibretroCheatCatalog.lookupAt(cart,revision,(address,bound)->{
            if(address.equals(LibretroCheatCatalog.dat(revision)))return index(revision,address);
            LibretroCheatCatalog.HttpResult file=net.get(address,bound,null);
            if(file.status==404)return null;
            if(file.status!=200||file.data==null||file.data.length>bound)throw new IOException("Colección no disponible");
            raw[0]=file.data;
            return file.data;
        });
        Snapshot checked=new Snapshot(match,now,raw[0]);
        try{saveSnapshot(cart.sha,id,checked);}catch(IOException ignored){}
        return checked;
    }
    private byte[] index(String revision,String address)throws IOException{
        try(DataInputStream r=record("latest-index",LibretroCheatCatalog.DAT_LIMIT+128)){
            if(revision.equals(r.readUTF())){
                byte[] data=readBody(r,LibretroCheatCatalog.DAT_LIMIT);
                if(data!=null&&r.available()==0){
                    verifyIndex(data);
                    return data;
                }
            }
        }catch(IOException ignored){}
        LibretroCheatCatalog.HttpResult downloaded=net.get(address,LibretroCheatCatalog.DAT_LIMIT,null);
        byte[] data=downloaded.data;
        if(downloaded.status!=200||data==null||data.length>LibretroCheatCatalog.DAT_LIMIT)
            throw new IOException("Índice Libretro no disponible");
        // Verify the index shape before placing it in the immutable-revision cache.
        verifyIndex(data);
        try{write("latest-index",out->{out.writeUTF(revision);writeBody(out,data);});}catch(IOException ignored){}
        return data;
    }
    private static void verifyIndex(byte[] data)throws IOException{
        LibretroCheatCatalog.identify(data,new CheatIndex.Cart("AAAA",0,0,"",
            "0000000000000000000000000000000000000000",0));
    }
    private static final class Ref {
        final String revision,etag;
        Ref(String revision,String etag){this.revision=revision;this.etag=etag;}
    }
    private Ref readRef(){
        try(DataInputStream r=record("latest-ref",REVISION_LIMIT)){
            String revision=r.readUTF(),etag=safeTag(readString(r));
            return revision.matches("[a-f0-9]{40}")&&r.available()==0?new Ref(revision,etag):null;
        }catch(IOException badCache){return null;}
    }
    private static boolean sameRef(Ref old,String revision,String tag){
        return old!=null&&revision.equals(old.revision)&&Objects.equals(tag,old.etag);
    }
    private void saveRef(String revision,String tag)throws IOException{
        write("latest-ref",out->{out.writeUTF(revision);writeString(out,tag);});
    }
    private static String safeTag(String tag){
        return tag!=null&&tag.length()<=512&&tag.matches("(?:W/)?\"[!#-~]*\"")?tag:null;
    }
    private void saveSnapshot(String filename,String id,Snapshot snap)throws IOException{
        write("catalog-"+filename,out->{
            out.writeUTF(id);out.writeUTF(snap.match.revision);writeString(out,snap.match.edition);
            writeString(out,snap.match.artifact);out.writeLong(snap.checkedAtMillis);writeBody(out,snap.raw);
        });
        File[] files=directory.listFiles((dir,name)->name.matches("catalog-[a-f0-9]{64}"));
        if(files!=null){
            long bytes=0;
            for(File file:files)bytes+=file.length();
            if(bytes>COLLECTION_BUDGET){
                Arrays.sort(files,Comparator.comparingLong(File::lastModified));
                for(File file:files){
                    if(bytes<=COLLECTION_BUDGET)break;
                    long n=file.length();
                    if(!file.getName().equals("catalog-"+filename)&&file.delete())bytes-=n;
                }
            }
        }
    }
    private DataInputStream record(String name,int bound)throws IOException{
        try(DataInputStream in=new DataInputStream(new FileInputStream(new File(directory,name)))){
            if(in.readInt()!=VERSION)throw new IOException("Versión de caché no compatible");
            int n=in.readInt();
            if(n<0||n>bound)throw new IOException("Tamaño de caché fuera de límite");
            byte[] checksum=new byte[HEADER-8],body=new byte[n];
            in.readFully(checksum);in.readFully(body);
            if(in.read()!=-1||!MessageDigest.isEqual(checksum,sha256(body)))throw new IOException("Caché inválida");
            return new DataInputStream(new ByteArrayInputStream(body));
        }
    }
    interface Record {void write(DataOutputStream out)throws IOException;}
    private void write(String name,Record record)throws IOException{
        if(!directory.isDirectory()&&!directory.mkdirs()&&!directory.isDirectory())throw new IOException("Caché no disponible");
        ByteArrayOutputStream bytes=new ByteArrayOutputStream();
        try(DataOutputStream out=new DataOutputStream(bytes)){record.write(out);}
        byte[] body=bytes.toByteArray();
        File tmp=File.createTempFile("libretro-",".tmp",directory);
        try{
            try(FileOutputStream file=new FileOutputStream(tmp);DataOutputStream out=new DataOutputStream(file)){
                out.writeInt(VERSION);out.writeInt(body.length);out.write(sha256(body));out.write(body);out.flush();
                file.getFD().sync();
            }
            Files.move(tmp.toPath(),new File(directory,name).toPath(),StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
        }finally{tmp.delete();}
    }
    private static byte[] sha256(byte[] body)throws IOException{
        try{return MessageDigest.getInstance("SHA-256").digest(body);}
        catch(NoSuchAlgorithmException impossible){throw new IOException(impossible);}
    }
    private static void writeString(DataOutputStream out,String text)throws IOException{
        out.writeBoolean(text!=null);if(text!=null)out.writeUTF(text);
    }
    private static String readString(DataInputStream in)throws IOException{return in.readBoolean()?in.readUTF():null;}
    private static void writeBody(DataOutputStream out,byte[] body)throws IOException{
        out.writeInt(body==null?-1:body.length);if(body!=null)out.write(body);
    }
    private static byte[] readBody(DataInputStream in,int bound)throws IOException{
        int n=in.readInt();if(n==-1)return null;
        if(n<0||n>bound||n>in.available())throw new IOException("Caché truncada");
        byte[] out=new byte[n];in.readFully(out);return out;
    }
}
