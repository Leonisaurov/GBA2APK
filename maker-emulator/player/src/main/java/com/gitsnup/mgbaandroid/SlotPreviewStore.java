package com.gitsnup.mgbaandroid;

import java.io.*;
import java.nio.file.*;
import java.security.*;
import java.util.Arrays;

/** Private, versioned sidecar. A missing preview never prevents loading a state. */
final class SlotPreviewStore {
    static final int WIDTH=120, HEIGHT=80;
    private static final int MAGIC=0x47535031, MAX_STATE=16*1024*1024+36;
    private final Path dir;
    private final byte[] rom;

    static final class Entry {
        final int slot;
        final long modified;
        final boolean occupied;
        final int[] image;
        Entry(int slot,long modified,boolean occupied,int[] image){
            this.slot=slot;this.modified=modified;this.occupied=occupied;this.image=image;
        }
    }
    SlotPreviewStore(File dir,byte[] rom){
        if(rom.length!=32)throw new IllegalArgumentException("ROM fingerprint");
        this.dir=dir.toPath();this.rom=rom.clone();
    }
    private Path state(int slot){
        if(slot<1||slot>5)throw new IllegalArgumentException("slot");
        return dir.resolve("cartridge.gba.slot"+slot+".state");
    }
    private Path preview(int slot){return state(slot).resolveSibling(state(slot).getFileName()+".preview");}
    private static boolean file(Path p){return Files.isRegularFile(p,LinkOption.NOFOLLOW_LINKS);}
    private static byte[] digest(Path p)throws IOException{
        if(!file(p)||Files.size(p)>MAX_STATE)return null;
        try(InputStream in=Files.newInputStream(p,LinkOption.NOFOLLOW_LINKS)){
            MessageDigest md=MessageDigest.getInstance("SHA-256");
            byte[] b=new byte[8192];int total=0;
            for(int n;(n=in.read(b))>=0;){
                total+=n;if(total>MAX_STATE)return null;md.update(b,0,n);
            }
            return total>36?md.digest():null;
        }catch(NoSuchAlgorithmException e){throw new AssertionError(e);}
    }
    void record(int slot,int[] pixels){
        Path dest=preview(slot),temp=null;
        try{
            // Prevent stale metadata even when thumbnail generation fails.
            Files.deleteIfExists(dest);
            if(pixels==null||pixels.length!=240*160)return;
            byte[] stateHash=digest(state(slot));
            if(stateHash==null)return;
            temp=Files.createTempFile(dir,"slot-preview-",".tmp");
            try(DataOutputStream out=new DataOutputStream(new BufferedOutputStream(Files.newOutputStream(temp)))){
                out.writeInt(MAGIC);out.write(rom);out.write(stateHash);
                for(int y=0;y<HEIGHT;y++)for(int x=0;x<WIDTH;x++)
                    out.writeInt(pixels[(y*2)*240+x*2]|0xff000000);
            }
            Files.move(temp,dest,StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
        }catch(IOException ignored){
            // Save state remains authoritative.
        }finally{
            if(temp!=null)try{Files.deleteIfExists(temp);}catch(IOException ignored){}
        }
    }
    Entry get(int slot){
        Path state=state(slot),preview=preview(slot);
        if(!file(state))return new Entry(slot,0,false,null);
        long date=0;
        try{
            date=Files.getLastModifiedTime(state,LinkOption.NOFOLLOW_LINKS).toMillis();
            if(file(preview)&&Files.size(preview)==68+4*WIDTH*HEIGHT){
                try(DataInputStream in=new DataInputStream(new BufferedInputStream(Files.newInputStream(preview,LinkOption.NOFOLLOW_LINKS)))){
                    byte[] romHash=new byte[32],stateHash=new byte[32];
                    if(in.readInt()!=MAGIC)return new Entry(slot,date,true,null);
                    in.readFully(romHash);in.readFully(stateHash);
                    if(Arrays.equals(rom,romHash)&&Arrays.equals(digest(state),stateHash)){
                        int[] image=new int[WIDTH*HEIGHT];
                        for(int i=0;i<image.length;i++)image[i]=in.readInt()|0xff000000;
                        if(in.read()==-1)return new Entry(slot,date,true,image);
                    }
                }
            }
        }catch(IOException ignored){}
        return new Entry(slot,date,true,null);
    }
}
