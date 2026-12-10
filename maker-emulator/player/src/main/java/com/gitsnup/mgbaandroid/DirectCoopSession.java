package com.gitsnup.mgbaandroid;

import java.io.*;
import com.gba2apk.coop.CoopProfile.VerifiedCoopProfile;
import java.net.SocketTimeoutException;
import java.nio.ByteBuffer;
import java.security.*;
import java.util.concurrent.*;

/** Owns an authenticated v3 socket; bounded raw frames only, never a reference to the emulator. */
final class DirectCoopSession implements AutoCloseable,DirectCoopOwner.Link {
    private final javax.net.ssl.SSLSocket socket;
    private final DataInputStream in;
    private final DataOutputStream out;
    private final ArrayBlockingQueue<byte[]> incoming=new ArrayBlockingQueue<>(24), outgoing=new ArrayBlockingQueue<>(24);
    private final boolean host, chat;
    private final long busyEpoch;
    private volatile boolean closed;
    private boolean started;
    private static byte[] profile(VerifiedCoopProfile verified)throws GeneralSecurityException{
        if(verified==null||verified.romSize()!=16*1024*1024)throw new GeneralSecurityException("Co-op profile");
        byte[] digest=verified.profileDigest();
        if(digest==null||digest.length!=32)throw new GeneralSecurityException("Co-op profile fingerprint");
        MessageDigest md=MessageDigest.getInstance("SHA-256");
        md.update((verified.chatCapable()?"GBA2APK:coop:verified-abi7:length-framed-keyboard-lease:v2":
            "GBA2APK:coop:verified-abi4:withdraw-before-identity:v1").getBytes(java.nio.charset.StandardCharsets.US_ASCII));
        md.update(digest);
        return ByteBuffer.allocate(36).put((byte)(verified.chatCapable()?4:3)).put((byte)3).putShort((short)(verified.chatCapable()?2:1)).put(md.digest()).array();
    }
    private DirectCoopSession(javax.net.ssl.SSLSocket s,boolean host,VerifiedCoopProfile profile,boolean chatOptIn)throws IOException,GeneralSecurityException{
        socket=s;this.host=host;socket.setSoTimeout(4000);
        in=new DataInputStream(socket.getInputStream());out=new DataOutputStream(socket.getOutputStream());
        byte[] own=profile(profile),other=new byte[own.length];
        out.write(own);out.flush();in.readFully(other);
        boolean match=MessageDigest.isEqual(own,other);
        out.writeByte(match?1:0);out.flush();
        if(in.readUnsignedByte()!=1||!match)throw new IOException("v3 profile not mutually accepted");
        chat=CoopChatFraming.consent(profile.chatCapable(),chatOptIn,in,out);
        busyEpoch=chat?CoopChatFraming.busyEpoch(host,in,out):0;
        socket.setSoTimeout(200);
    }
    static DirectCoopSession fromLan(DirectCoopLanTls.Authenticated proof,VerifiedCoopProfile profile)throws Exception{
        return fromLan(proof,profile,false);
    }
    static DirectCoopSession fromLan(DirectCoopLanTls.Authenticated proof,VerifiedCoopProfile profile,boolean chatOptIn)throws Exception{
        try(DirectCoopLanTls.Authenticated verified=proof){
            javax.net.ssl.SSLSocket socket=verified.take();
            try{return new DirectCoopSession(socket,verified.host,profile,chatOptIn);}
            catch(Exception e){socket.close();throw e;}
        }
    }
    public boolean host(){return host;}
    public boolean closed(){return closed;}
    boolean isClosed(){return closed;}
    public boolean chatCapable(){return chat&&!closed;}
    public boolean busyCapable(){return chatCapable()&&busyEpoch!=0;}
    public long busyEpoch(){return busyCapable()?busyEpoch:0;}
    public byte[] poll(){return incoming.poll();}
    public void send(byte[] b)throws IOException{
        if(closed||!CoopChatFraming.valid(chat,b)||!outgoing.offer(b.clone()))throw new IOException("co-op transport unavailable");
    }
    synchronized boolean start(){
        if(started||closed)return false;started=true;
        new Thread(this::read,"MakerCoopRx").start();new Thread(this::write,"MakerCoopTx").start();return true;
    }
    private void read(){
        long rateAt=System.nanoTime();int count=0;
        try{
            while(!closed){
                int first;
                try{first=in.readUnsignedByte();}catch(SocketTimeoutException e){continue;}
                byte[] data=CoopChatFraming.start(chat,first);int pos=chat?0:1;
                long opened=System.nanoTime();
                while(pos<data.length){
                    int n=in.read(data,pos,data.length-pos);
                    if(n<0||System.nanoTime()-opened>300_000_000L)throw new IOException("incomplete frame");
                    pos+=n;
                }
                long now=System.nanoTime();
                if(now-rateAt>=1_000_000_000L){count=0;rateAt=now;}
                if(!CoopChatFraming.valid(chat,data)||++count>24||!incoming.offer(data))
                    throw new IOException("co-op frame, rate or queue quota");
            }
        }catch(IOException|RuntimeException ignored){}finally{close();}
    }
    private void write(){
        try{
            while(!closed){byte[] payload=outgoing.poll(100,TimeUnit.MILLISECONDS);
                if(payload!=null&&!closed){CoopChatFraming.write(chat,out,payload);out.flush();}
            }
        }catch(IOException|InterruptedException ignored){}finally{close();}
    }
    @Override public synchronized void close(){
        if(closed)return;closed=true;incoming.clear();outgoing.clear();
        new Thread(()->{try{socket.close();}catch(IOException ignored){}},"MakerCoopClose").start();
    }
}
