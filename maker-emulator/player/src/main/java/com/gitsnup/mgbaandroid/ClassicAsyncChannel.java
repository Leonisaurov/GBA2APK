package com.gitsnup.mgbaandroid;

import java.io.*;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.atomic.AtomicBoolean;

/** Lab-only adapter for the exact Player nonblocking cable owner contract. */
final class ClassicAsyncChannel implements DirectLinkOwner.Channel {
    static final int CAP=16;
    private final ClassicTlsStream tls;
    private final ArrayBlockingQueue<DirectLinkOwner.Packet> rx=new ArrayBlockingQueue<>(CAP);
    private final ArrayBlockingQueue<DirectLinkOwner.Packet> tx=new ArrayBlockingQueue<>(CAP);
    private final AtomicBoolean closed=new AtomicBoolean();
    private final Thread reader,writer;

    ClassicAsyncChannel(ClassicTlsStream stream) throws IOException {
        tls=stream;
        tls.claimAsync();
        reader=thread("ClassicLinkRx",this::read);
        writer=thread("ClassicLinkTx",this::write);
        reader.start();
        writer.start();
    }
    static Thread thread(String name,Runnable task){
        Thread t=new Thread(task,name);
        t.setDaemon(true);
        return t;
    }
    public boolean send(DirectLinkOwner.Packet p){
        if(isClosed())return false;
        if(p==null||!p.valid()||!tx.offer(p)){close();return false;}
        if(isClosed()){tx.clear();return false;}
        return true;
    }
    public DirectLinkOwner.Packet poll(){
        DirectLinkOwner.Packet p=rx.poll();
        return isClosed()?null:p;
    }
    public boolean isClosed(){return closed.get();}
    public void close(){
        if(!closed.compareAndSet(false,true))return;
        rx.clear();tx.clear();
        thread("ClassicLinkClose",()->{
            try{tls.close();}catch(IOException ignored){}
            finally{reader.interrupt();writer.interrupt();}
        }).start();
    }
    private void read(){
        try {
            while(!isClosed()){
                DirectLanWire.Event e=DirectLanWire.readEvent(new DataInputStream(
                    new ByteArrayInputStream(tls.readAsync(16))));
                if(!rx.offer(new DirectLinkOwner.Packet(e.kind,e.epoch,e.round,e.word,e.baud)))break;
                if(isClosed()){rx.clear();break;}
            }
        }catch(IOException | IllegalArgumentException ignored){}finally{close();}
    }
    private void write(){
        ByteArrayOutputStream bytes=new ByteArrayOutputStream(16);
        DataOutputStream out=new DataOutputStream(bytes);
        try{
            while(!isClosed()){
                DirectLinkOwner.Packet p=tx.take();
                if(isClosed())break;
                bytes.reset();
                DirectLanWire.writeEvent(out,new DirectLanWire.Event(p.kind,p.epoch,p.round,p.word,p.baud));
                tls.writeAsync(bytes.toByteArray());
            }
        }catch(IOException | InterruptedException ignored){}finally{close();}
    }
}
