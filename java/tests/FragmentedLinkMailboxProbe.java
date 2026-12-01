package com.gba2apk.game;

import java.io.*;
import java.util.ArrayDeque;
import java.util.function.BooleanSupplier;

public final class FragmentedLinkMailboxProbe {
    private static final class Direction {
        final ByteArrayOutputStream staged=new ByteArrayOutputStream();
        final ArrayDeque<Integer> readable=new ArrayDeque<>();
        int readBytes;
        boolean closed;
        final OutputStream sink=new OutputStream(){
            @Override public void write(int value) throws IOException{
                synchronized(Direction.this){
                    if(closed)throw new IOException("cut");
                    staged.write(value);Direction.this.notifyAll();
                }
            }
        };
        final InputStream source=new InputStream(){
            @Override public int read() throws IOException{
                synchronized(Direction.this){
                    try{
                        while(readable.isEmpty()&&!closed)Direction.this.wait();
                    }catch(InterruptedException e){throw new InterruptedIOException("reader stopped");}
                    if(readable.isEmpty())return -1;
                    ++readBytes;Direction.this.notifyAll();
                    return readable.remove();
                }
            }
            // Force partial readFully progress even if caller requests the entire payload.
            @Override public int read(byte[] dst,int off,int count) throws IOException{
                if(count==0)return 0;
                int value=read();
                if(value<0)return -1;
                dst[off]=(byte)value;
                return 1;
            }
        };
        synchronized void release(int count){
            await(this,()->staged.size()>=count,"staged bytes");
            byte[] bytes=staged.toByteArray();staged.reset();
            for(int i=0;i<count;i++)readable.add(bytes[i]&255);
            staged.write(bytes,count,bytes.length-count);notifyAll();
        }
        synchronized int consumed(){return readBytes;}
        synchronized void close(){closed=true;staged.reset();readable.clear();notifyAll();}
    }
    private static final class Streams {
        final Direction down=new Direction(),up=new Direction();
        LinkMailbox parent(){return new LinkMailbox(LinkConnection.over(up.source,down.sink,this::cut));}
        LinkMailbox child(){return new LinkMailbox(LinkConnection.over(down.source,up.sink,this::cut));}
        void cut(){down.close();up.close();}
    }
    private static void check(boolean ok,String why){if(!ok)throw new AssertionError(why);}
    private static void await(Direction d,BooleanSupplier done,String why){
        long end=System.nanoTime()+3_000_000_000L;
        synchronized(d){
            while(!done.getAsBoolean()){
                long left=end-System.nanoTime();
                check(left>0,why);
                try{d.wait(Math.max(1,left/1_000_000L));}
                catch(InterruptedException e){throw new AssertionError(e);}
            }
        }
    }
    private static void pumpUntil(BooleanSupplier done,MultiplayerSession p,MultiplayerSession c){
        long end=System.nanoTime()+3_000_000_000L;
        while(!done.getAsBoolean()){
            p.pump();c.pump();
            check(System.nanoTime()-end<0,"worker session timeout");
            Thread.yield();
        }
    }
    public static void main(String[] args) throws IOException{
        final int mode=MultiplayerSerial.MODE|MultiplayerSerial.IRQ;
        Streams streams=new Streams();
        try(LinkMailbox pm=streams.parent();LinkMailbox cm=streams.child()){
            MultiplayerSerial p=new MultiplayerSerial(false),c=new MultiplayerSerial(true);
            MultiplayerSession ps=new MultiplayerSession(p,false,pm),cs=new MultiplayerSession(c,true,cm);
            p.writeControl(mode);c.writeControl(mode);ps.pump();cs.pump();
            streams.down.release(16);streams.up.release(16);
            pumpUntil(()->p.ready()&&c.ready(),ps,cs);
            p.writeSend(0x4242);c.writeSend(0x2525);
            check(ps.startRound(),"request");
            streams.down.release(16);
            pumpUntil(c::busy,ps,cs);
            int before=streams.up.consumed();
            streams.up.release(9); // 6 header + 3 payload, inside real readFully.
            await(streams.up,()->streams.up.readBytes==before+9,"fragment consumed");
            ps.pump();
            check(p.busy()&&c.busy()&&!p.takeInterrupt()&&!c.takeInterrupt(),"partial reply stays blocked");
            streams.up.release(7);
            pumpUntil(()->!p.busy(),ps,cs);
            streams.down.release(16);
            pumpUntil(()->!c.busy(),ps,cs);
            check(p.takeInterrupt()&&c.takeInterrupt()&&p.readReceive(1)==0x2525&&c.readReceive(0)==0x4242,"completion");
            check(ps.startRound(),"cut round");
            streams.down.release(16);
            pumpUntil(c::busy,ps,cs);
            int received=streams.up.consumed();
            streams.up.release(9);
            await(streams.up,()->streams.up.readBytes==received+9,"truncated route reached payload");
            streams.cut();
            pumpUntil(()->!ps.isLive()&&!cs.isLive(),ps,cs);
            check(!p.busy()&&!c.busy()&&(p.readControl()&MultiplayerSerial.ERROR)!=0&&
                (c.readControl()&MultiplayerSerial.ERROR)!=0,"actual mailbox aborts on truncation");
        }
        System.out.println("PASS real LinkMailbox workers and LinkConnection over gated, fragmented streams");
    }
}
