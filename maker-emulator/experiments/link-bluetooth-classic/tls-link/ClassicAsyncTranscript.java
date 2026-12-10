package com.gitsnup.mgbaandroid;

import java.io.IOException;
import java.util.concurrent.TimeUnit;

/** Full-duplex synthetic Android holdout; no game or native runtime. */
final class ClassicAsyncTranscript {
    static final int ROUNDS=100;
    private static final long EPOCH=7;
    private static final long FRAME_NS=TimeUnit.SECONDS.toNanos(2);

    static long exchange(StreamTlsLab tls,boolean host) throws IOException {
        try(CloseChannel lease=new CloseChannel(new ClassicAsyncChannel(tls))){
            ClassicAsyncChannel link=lease.ch;
            if(host){
                expect(link,0,0,1);
                send(link,0,0,1);
            }else{
                send(link,0,0,1);
                expect(link,0,0,1);
            }
            final long start=System.nanoTime();
            for(int i=1;i<=ROUNDS;i++){
                send(link,host?1:2,i,host?i:0xffff-i);
                expect(link,host?2:1,i,host?0xffff-i:i);
            }
            final long us=TimeUnit.NANOSECONDS.toMicros(System.nanoTime()-start);
            if(host){
                expect(link,0,0,0);
                send(link,0,0,0);
                // Guest can only close after it receives this final reply.
                long until=System.nanoTime()+FRAME_NS;
                while(!link.isClosed() && System.nanoTime()<until)waitFrame();
                if(!link.isClosed())throw new IOException("Async peer close not delivered");
            }else{
                send(link,0,0,0);
                expect(link,0,0,0);
            }
            return us;
        }
    }
    private static void expect(ClassicAsyncChannel ch,int kind,int round,int word)throws IOException{
        long until=System.nanoTime()+FRAME_NS;
        while(System.nanoTime()<until && !ch.isClosed()){
            DirectLinkOwner.Packet p=ch.poll();
            if(p==null){waitFrame();continue;}
            if(p.kind==kind && p.epoch==EPOCH && p.round==round && p.word==word && p.baud==(kind==0?0:3))return;
            throw new IOException("Async serial mismatch");
        }
        throw new IOException("Async serial not delivered");
    }
    private static void send(ClassicAsyncChannel c,int kind,int round,int word)throws IOException{
        if(!c.send(new DirectLinkOwner.Packet(kind,EPOCH,round,word,kind==0?0:3)))
            throw new IOException("Async write refused");
    }
    private static void waitFrame()throws IOException{
        try{Thread.sleep(1);}
        catch(InterruptedException interrupted){Thread.currentThread().interrupt();throw new IOException("Interrupted");}
    }
    private static final class CloseChannel implements AutoCloseable {
        final ClassicAsyncChannel ch;
        CloseChannel(ClassicAsyncChannel ch){this.ch=ch;}
        public void close(){ch.close();}
    }
}
