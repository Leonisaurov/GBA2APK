package com.gba2apk.game;

import java.io.Closeable;
import java.io.IOException;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.atomic.AtomicBoolean;

/** Owns a connected wire; only daemon I/O workers touch blocking send/receive. */
final class LinkMailbox implements MultiplayerSession.Mailbox,Closeable {
    private static final int CAPACITY=32;
    private final LinkConnection link;
    private final ArrayBlockingQueue<byte[]> inbound=new ArrayBlockingQueue<>(CAPACITY);
    private final ArrayBlockingQueue<byte[]> outbound=new ArrayBlockingQueue<>(CAPACITY);
    private final AtomicBoolean open=new AtomicBoolean(true);
    private final Thread reader,writer;

    LinkMailbox(LinkConnection link){
        this.link=link;
        // The embedded Android Java compiler has no LambdaMetafactory
        // in its SDK boot classpath; these are ordinary Java classes.
        reader=worker("gba-link-reader",new Runnable(){public void run(){LinkMailbox.this.read();}});
        writer=worker("gba-link-writer",new Runnable(){public void run(){LinkMailbox.this.write();}});
        reader.start();writer.start();
    }
    private static Thread worker(String name,Runnable work){
        Thread t=new Thread(work,name);t.setDaemon(true);return t;
    }
    // Framing can mark the wire closed before an I/O fault unwinds into
    // the mailbox worker, especially if the transport cleanup blocks.
    @Override public boolean isOpen(){return open.get()&&link.isOpen();}
    @Override public boolean offer(byte[] bytes){return isOpen()&&outbound.offer(bytes);}
    @Override public byte[] poll(){return inbound.poll();}
    private void read(){
        try{
            while(open.get()){
                byte[] b=link.receive();
                if(b==null||!inbound.offer(b))break;
            }
        }catch(IOException|SecurityException expected){}
        finally{stop();}
    }
    private void write(){
        try{while(open.get())link.send(outbound.take());}
        catch(IOException|InterruptedException|SecurityException expected){}
        finally{stop();}
    }
    private void stop(){
        try{close();}catch(IOException|SecurityException expected){}
    }
    /** Close outside the game/UI thread; closes the transport and unblocks both workers. */
    @Override public void close() throws IOException {
        if(open.compareAndSet(true,false)){
            reader.interrupt();writer.interrupt();link.close();
        }
    }
}
