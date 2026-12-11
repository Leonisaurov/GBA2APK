package com.gitsnup.mgbaandroid;

import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;

public final class BatteryBackupTest {
    private interface Attempt {void run() throws IOException;}
    private static void refused(Attempt action)throws Exception{
        try{action.run();throw new AssertionError("Unsafe backup was reported as success");}
        catch(IOException expected){}
    }
    private static final class TestFile implements BatteryBackup.Target,AutoCloseable {
        private final RandomAccessFile file;
        final int mode;
        int writes, syncs;
        boolean probedEnd;
        TestFile(Path path,int mode)throws IOException{file=new RandomAccessFile(path.toFile(),"rw");this.mode=mode;}
        @Override public long length()throws IOException{return file.length();}
        @Override public void rewind()throws IOException{file.seek(0);}
        @Override public int write(byte[] bytes,int offset,int count)throws IOException{
            if(mode==1 && writes>0)return 0;
            int n=Math.min(7,count);
            file.write(bytes,offset,n);writes++;
            return n;
        }
        @Override public int read(byte[] bytes,int count)throws IOException{
            int n=file.read(bytes,0,Math.min(11,count));
            if(n==-1){
                probedEnd=true;
                if(mode==5)return 0; // ambiguous no-progress indication, not verified EOF
                if(mode==6)file.setLength(file.length()-1); // size changes at the verification boundary
            }
            return n;
        }
        @Override public void sync()throws IOException{
            syncs++;
            if(mode==2)throw new IOException("Forced sync failure");
            if(mode==3){file.seek(file.length()/2);file.write(0x37);}
            if(mode==4){file.seek(file.length());file.write(0x37);}
            file.getFD().sync();
        }
        @Override public void close()throws IOException{file.close();}
    }
    private static byte[] data(int size){
        byte[] bytes=new byte[size];
        for(int i=0;i<size;i++)bytes[i]=(byte)((i*19+7)&255);
        return bytes;
    }
    public static void main(String[] args)throws Exception{
        Path p=Files.createTempFile("maker-battery-",".sav");
        try{
            for(int base:new int[]{512,8192,32768,65536,131072})
                for(int extra:new int[]{0,16}){
                    byte[] bytes=data(base+extra);Files.write(p,new byte[0]);
                    try(TestFile f=new TestFile(p,0)){
                        BatteryBackup.writeExact(f,bytes);
                        if(f.syncs!=1||!f.probedEnd)throw new AssertionError("No durable full readback");
                    }
                    if(!Arrays.equals(bytes,Files.readAllBytes(p)))throw new AssertionError("Changed .sav format");
                }
            byte[] standard=data(512),old={110,20,30};
            Files.write(p,old);
            try(TestFile f=new TestFile(p,0)){
                refused(()->BatteryBackup.writeExact(f,standard));
                if(f.writes!=0 || f.syncs!=0)throw new AssertionError("Overwrote existing document");
            }
            if(!Arrays.equals(old,Files.readAllBytes(p)))throw new AssertionError("Existing file changed");
            for(int mode:new int[]{1,2,3,4,5,6}){
                Files.write(p,new byte[0]);
                try(TestFile f=new TestFile(p,mode)){refused(()->BatteryBackup.writeExact(f,standard));}
            }
            try(TestFile f=new TestFile(p,0)){refused(()->BatteryBackup.writeExact(f,new byte[511]));}
            if(!BatteryBackup.filename("../Pokémon: Esmeralda").equals("Pokémon Esmeralda-respaldo.sav"))
                throw new AssertionError("Unsafe filename");
            if(!BatteryBackup.filename(null).equals("partida-respaldo.sav"))throw new AssertionError("Empty filename");
            System.out.println("PASS .sav exact local file transfer: 10 canonical sizes, short I/O, nonempty target, sync/readback/EOF failure and safe names");
        } finally {Files.deleteIfExists(p);}
    }
}
