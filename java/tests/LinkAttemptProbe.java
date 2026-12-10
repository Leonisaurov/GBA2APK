package com.gba2apk.game;

import java.io.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

public final class LinkAttemptProbe {
    private static void check(boolean ok){if(!ok)throw new AssertionError();}
    private static LinkConnection resource(AtomicInteger calls){
        return LinkConnection.over(new ByteArrayInputStream(new byte[0]),new ByteArrayOutputStream(),calls::incrementAndGet);
    }
    private static void unopened() throws Exception{
        LinkAttempt attempt=new LinkAttempt();check(attempt.cancel()==null);
        AtomicInteger calls=new AtomicInteger();
        try{attempt.own(resource(calls));throw new AssertionError("opened after cancel");}
        catch(IOException expected){}
        check(calls.get()==1);
    }
    private static void cancelledWhileBlocked() throws Exception{
        LinkAttempt attempt=new LinkAttempt();
        AtomicInteger calls=new AtomicInteger();LinkConnection socket=attempt.own(resource(calls));
        ExecutorService io=Executors.newSingleThreadExecutor();
        try{
            CountDownLatch ready=new CountDownLatch(1),go=new CountDownLatch(1);
            Future<?> pending=io.submit(()->{
                ready.countDown();check(go.await(2,TimeUnit.SECONDS));
                try{attempt.completed(socket);throw new AssertionError("late completion delivered");}
                catch(IOException expected){}
                return null;
            });
            check(ready.await(2,TimeUnit.SECONDS));Closeable canceled=attempt.cancel();
            check(canceled==socket);canceled.close();go.countDown();
            pending.get(2,TimeUnit.SECONDS);
            check(calls.get()==1&&!attempt.take(socket));
        }finally{io.shutdownNow();}
    }
    private static void transfer() throws Exception{
        LinkAttempt attempt=new LinkAttempt();
        AtomicInteger calls=new AtomicInteger();LinkConnection socket=attempt.own(resource(calls));
        check(attempt.completed(socket)==socket&&attempt.take(socket)&&!attempt.take(socket));
        check(attempt.cancel()==null&&calls.get()==0);socket.close();check(calls.get()==1);
    }
    public static void main(String[] args)throws Exception{
        unopened();cancelledWhileBlocked();transfer();
        System.out.println("PASS link cancellation before open and during I/O; late results closed, ownership transfers once");
    }
}
