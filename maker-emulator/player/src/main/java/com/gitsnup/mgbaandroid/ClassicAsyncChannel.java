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
        // Wake a queue wait even if the carrier takes time to close.
        reader.interrupt();writer.interrupt();
        thread("ClassicLinkClose",()->{
            try{tls.close();}catch(IOException ignored){}
        }).start();
    }
    private void read(){
        try {
            while(!isClosed()){
                DirectLanWire.Event e=DirectLanWire.readEvent(new DataInputStream(
                    new ByteArrayInputStream(tls.readAsync(16))));
                // Match LAN: stop reading while the bounded FIFO is full.
                // This worker is interruptible; the emulation owner never waits.
                rx.put(new DirectLinkOwner.Packet(e.kind,e.epoch,e.round,e.word,e.baud));
                if(isClosed()){rx.clear();break;}
            }
        }catch(IOException | IllegalArgumentException | InterruptedException ignored){}finally{close();}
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
