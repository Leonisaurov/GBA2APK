package com.gitsnup.mgbaandroid;

import java.io.IOException;

/** Local battery-save transfer. Reports success only after durable exact readback. */
final class BatteryBackup {
    private BatteryBackup(){}
    interface Target {
        long length() throws IOException;
        void rewind() throws IOException;
        int write(byte[] bytes,int offset,int count) throws IOException;
        /** Returns a positive byte count, or -1 at end of file. */
        int read(byte[] bytes,int count) throws IOException;
        void sync() throws IOException;
    }

    static boolean validLength(int length){
        for(int base:new int[]{512,8192,32768,65536,131072})
            if(length==base || length==base+16)return true;
        return false;
    }

    static void writeExact(Target target,byte[] bytes) throws IOException {
        if(bytes==null || !validLength(bytes.length))throw new IOException("Invalid battery image length");
        if(target.length()!=0)throw new IOException("Target is not a new empty document");
        target.rewind();
        for(int offset=0;offset<bytes.length;){
            int n=target.write(bytes,offset,bytes.length-offset);
            if(n<=0 || n>bytes.length-offset)throw new IOException("Incomplete backup write");
            offset+=n;
        }
        target.sync();
        if(target.length()!=bytes.length)throw new IOException("Wrong backup size");
        target.rewind();
        byte[] actual=new byte[4096];
        for(int offset=0;offset<bytes.length;){
            int bound=Math.min(actual.length,bytes.length-offset);
            int n=target.read(actual,bound);
            if(n<=0 || n>bound)throw new IOException("Incomplete backup readback");
            for(int i=0;i<n;i++)
                if(actual[i]!=bytes[offset+i])throw new IOException("Backup readback differs");
            offset+=n;
        }
        if(target.read(actual,1)!=-1 || target.length()!=bytes.length)
            throw new IOException("Could not verify backup end");
    }

    static String filename(CharSequence label){
        StringBuilder name=new StringBuilder();
        if(label!=null)
            for(int i=0;i<label.length() && name.length()<56;i++){
                char c=label.charAt(i);
                if(Character.isLetterOrDigit(c) || c==' ' || c=='-' || c=='_')name.append(c);
            }
        String title=name.toString().trim();
        return (title.isEmpty()?"partida":title)+"-respaldo.sav";
    }
}
