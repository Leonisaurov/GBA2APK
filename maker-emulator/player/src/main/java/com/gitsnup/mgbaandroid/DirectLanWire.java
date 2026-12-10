package com.gitsnup.mgbaandroid;

import java.io.*;
import java.net.Socket;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.atomic.AtomicBoolean;

/** Fixed serial event framing. Socket I/O never runs on the emulation owner or UI. */
final class DirectLanWire implements Closeable {
    private static final int CAP=16;
    private final Socket socket;
    private final ArrayBlockingQueue<Event> incoming=new ArrayBlockingQueue<>(CAP),outgoing=new ArrayBlockingQueue<>(CAP);
    private final AtomicBoolean closed=new AtomicBoolean();
    private final Thread read,write;

    static final class Event {
        final int kind,word,baud;
        final long epoch,round;
        Event(int kind,long epoch,long round,int word,int baud){
            if(epoch<=0||kind<0||kind>2||word<0||word>65535||baud<0||baud>3||
               (kind==0?(word>1||baud!=0||round!=0):round<=0||round>0xffffffffL))
                throw new IllegalArgumentException("Invalid Link event");
            this.kind=kind;this.epoch=epoch;this.round=round;this.word=word;this.baud=baud;
        }
    }
    DirectLanWire(Socket socket){ // already authorized and encrypted; do not create from an arbitrary IP stream
        if(!(socket instanceof javax.net.ssl.SSLSocket))throw new IllegalArgumentException("TLS session required");
        this.socket=socket;
        read=worker("MakerLinkRx",this::readLoop);
        write=worker("MakerLinkTx",this::writeLoop);
        read.start();write.start();
    }
    boolean send(Event p){
        if(p==null||closed.get())return false;
        if(outgoing.offer(p))return !closed.get();
        close();return false;
    }
    Event poll(){
        Event p=incoming.poll();
        return closed.get()?null:p;
    }
    boolean isClosed(){return closed.get();}
    private static Thread worker(String name,Runnable body){
        Thread t=new Thread(body,name);t.setDaemon(true);return t;
    }
    private void readLoop(){
        try{
            DataInputStream in=new DataInputStream(new BufferedInputStream(socket.getInputStream()));
            while(!closed.get()){
                Event p=readEvent(in);
                if(!incoming.offer(p))break;
            }
        }catch(IOException|IllegalArgumentException ignored){}finally{close();}
    }
    private void writeLoop(){
        try{
            DataOutputStream out=new DataOutputStream(new BufferedOutputStream(socket.getOutputStream()));
            while(!closed.get()){
                writeEvent(out,outgoing.take());out.flush();
            }
        }catch(IOException|InterruptedException ignored){}finally{close();}
    }
    static Event readEvent(DataInput in) throws IOException {
        int kind=in.readUnsignedByte(),baud=in.readUnsignedByte(),word=in.readUnsignedShort();
        long epoch=in.readLong(),round=Integer.toUnsignedLong(in.readInt());
        return new Event(kind,epoch,round,word,baud);
    }
    static void writeEvent(DataOutput out,Event p) throws IOException {
        out.writeByte(p.kind);out.writeByte(p.baud);out.writeShort(p.word);
        out.writeLong(p.epoch);out.writeInt((int)p.round);
    }
    @Override public void close(){
        if(!closed.compareAndSet(false,true))return;
        incoming.clear();outgoing.clear();read.interrupt();write.interrupt();
        worker("MakerLinkClose",()->{try{socket.close();}catch(IOException ignored){}}).start();
    }
}
