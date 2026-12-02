package com.gba2apk.game;

import java.io.*;
import java.util.ArrayDeque;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

/** Deterministic interleavings around real LinkAttempt/LinkConnection/GamePlayback.
 * This is a host contract model, not an Android Activity or permission test. */
public final class LinkLifecycleContractProbe {
    private static void check(boolean ok,String issue){if(!ok)throw new AssertionError(issue);}
    private static final class Resource {
        int closes;
        final LinkConnection link=LinkConnection.over(new ByteArrayInputStream(new byte[0]),
            new ByteArrayOutputStream(),()->closes++);
    }
    private static final class Lifecycle {
        final GamePlayback playback=new GamePlayback(false);
        final ArrayDeque<Runnable> ui=new ArrayDeque<>(),worker=new ArrayDeque<>(),closer=new ArrayDeque<>(),late=new ArrayDeque<>();
        LinkAttempt opening;
        LinkConnection connected,attached;
        boolean foreground,destroyed;
        int attaches,detaches;
        void foreground(){check(!destroyed,"destroyed Activity cannot resume");foreground=true;playback.foreground(true);}
        LinkAttempt begin(){
            if(!foreground||opening!=null||connected!=null||!playback.claimLink())return null;
            return opening=new LinkAttempt();
        }
        void complete(LinkAttempt attempt,Resource r)throws IOException{
            LinkConnection link=attempt.completed(r.link);
            ui.add(()->{
                if(opening!=attempt||!foreground||!attempt.take(link)){closeLater(link);return;}
                opening=null;connected=link;
                worker.add(()->{if(connected==link){attached=link;attaches++;}});
            });
        }
        void failed(LinkAttempt attempt)throws IOException{
            Closeable owned=attempt.cancel();if(owned!=null)owned.close();
            ui.add(()->{if(opening==attempt){opening=null;playback.releaseLink();}});
        }
        void lost(LinkConnection link){ui.add(()->{if(connected==link)stop();});}
        void pause(){foreground=false;playback.foreground(false);stop();}
        void destroy(){pause();destroyed=true;}
        void stop(){
            LinkAttempt attempt=opening;opening=null;
            if(attempt!=null){closeLater(attempt.cancel());playback.releaseLink();}
            LinkConnection link=connected;connected=null;
            if(link!=null){
                worker.add(()->{
                    if(attached==link){attached=null;detaches++;}
                    playback.releaseLink();
                });
                closeLater(link);
            }
        }
        void closeLater(Closeable resource){
            if(resource==null)return;
            (destroyed?late:closer).add(()->{try{resource.close();}catch(IOException e){throw new AssertionError(e);}});
        }
        void finish(){for(Runnable r;(r=worker.poll())!=null;)r.run();
            for(Runnable r;(r=closer.poll())!=null;)r.run();
            for(Runnable r;(r=late.poll())!=null;)r.run();
        }
    }
    private static void lateAfterDestroy()throws IOException{
        Lifecycle l=new Lifecycle();l.foreground();
        LinkAttempt a=l.begin();Resource old=new Resource();l.complete(a,old);
        l.pause();l.destroy();
        l.ui.remove().run();
        check(l.late.size()==1&&old.closes==0,"late UI result was scheduled off-thread");
        l.finish();
        check(l.attaches==0&&l.detaches==0&&old.closes==1&&l.begin()==null,
            "destroyed attempt must not attach; underlying resource closes exactly once");
        Resource after=new Resource();
        try{a.own(after.link);throw new AssertionError("resource accepted after destroy");}
        catch(IOException expected){}
        check(after.closes==1,"I/O resource opened after cancellation closes");
    }
    private static void replaced()throws IOException{
        Lifecycle l=new Lifecycle();l.foreground();
        LinkAttempt a=l.begin();Resource old=new Resource();l.complete(a,old);
        l.pause();l.foreground();
        LinkAttempt b=l.begin();Resource fresh=new Resource();l.complete(b,fresh);
        l.ui.remove().run();check(l.opening==b,"stale completion replaced current opener");
        l.ui.remove().run();l.finish();
        check(l.attached==fresh.link&&l.attaches==1&&fresh.closes==0&&old.closes==1,"only replacement attaches");
        l.lost(old.link);l.ui.remove().run();
        check(l.connected==fresh.link,"stale loss stopped current session");
        l.stop();l.stop();check(l.begin()==null,"replacement must wait for worker detach");
        l.finish();
        check(l.attached==null&&l.detaches==1&&fresh.closes==1,"current session closes and detaches once");
    }
    private static void permissionFailure()throws IOException{
        Lifecycle l=new Lifecycle();l.foreground();
        LinkAttempt a=l.begin();Resource pending=new Resource();a.own(pending.link);
        // A permission is revoked after menu selection. Model the opener failure
        // branch (not the Android permission prompt, check, or signal itself).
        l.failed(a);l.pause();l.foreground();
        check(l.begin()!=null,"new explicit attempt allowed after resume");
        l.ui.remove().run();
        check(l.opening!=null&&l.attaches==0&&pending.closes==1,"late failure only belongs to failed attempt");
        l.stop();l.finish();
    }
    private static void acceptedButNotAttached()throws IOException{
        Lifecycle l=new Lifecycle();l.foreground();
        Resource r=new Resource();l.complete(l.begin(),r);l.ui.remove().run();
        l.pause();l.destroy();l.finish();
        check(l.attaches==0&&l.detaches==0&&r.closes==1,"queued attach invalidated before game worker");
    }
    private static final class Backend {
        final CountDownLatch readStarted=new CountDownLatch(1),releaseRead=new CountDownLatch(1),
            closed=new CountDownLatch(1), releaseClose=new CountDownLatch(1);
        final AtomicInteger closeCount=new AtomicInteger();
        final LinkMailbox mailbox;
        Backend(boolean security,boolean writeFailure){
            mailbox=new LinkMailbox(LinkConnection.over(new InputStream(){
                @Override public int read()throws IOException{
                    readStarted.countDown();
                    try{
                        // Simulated backend read waits for revocation or owner close.
                        if(!releaseRead.await(3,TimeUnit.SECONDS))throw new AssertionError("read release deadline");
                    }catch(InterruptedException closing){Thread.currentThread().interrupt();return -1;}
                    if(writeFailure||closeCount.get()!=0)return -1;
                    fail(security);return -1;
                }
            },new OutputStream(){
                @Override public void write(int b)throws IOException{
                    if(writeFailure)fail(security);
                }
            },()->{
                closeCount.incrementAndGet();closed.countDown();
                try{
                    if(!releaseClose.await(3,TimeUnit.SECONDS))throw new AssertionError("close release deadline");
                }catch(InterruptedException closing){Thread.currentThread().interrupt();}
                finally{releaseRead.countDown();}
            }));
        }
        static void fail(boolean security)throws IOException{
            if(security)throw new SecurityException("modeled permission revoked");
            throw new IOException("modeled permission revoked");
        }
    }
    private static void await(CountDownLatch latch,String description)throws InterruptedException{
        check(latch.await(2,TimeUnit.SECONDS),description);
    }
    private static void activeRevocation(boolean security,boolean writer)throws Exception{
        AtomicReference<Throwable> uncaught=new AtomicReference<>();
        Thread.UncaughtExceptionHandler prior=Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread,error)->{
            if(thread.getName().startsWith("gba-link-")){
                uncaught.compareAndSet(null,error);
            }else if(prior!=null)prior.uncaughtException(thread,error);
        });
        Backend old=null,fresh=null;
        try{
            old=new Backend(security,writer);
            await(old.readStarted,"mailbox reader not yet entered");
            check(old.mailbox.isOpen(),"transport must be active before failure");
            AtomicReference<LinkMailbox> current=new AtomicReference<>(old.mailbox);
            // 1. Release exactly one failed backend operation. No UI teardown yet.
            if(writer)check(old.mailbox.offer(new byte[]{1}),"failed to enqueue write");
            else old.releaseRead.countDown();
            await(old.closed,"failed backend didn't close");
            try{
                boolean openWhileClosing=old.mailbox.isOpen();
                boolean acceptedWhileClosing=old.mailbox.offer(new byte[]{2});
                check(!openWhileClosing&&!acceptedWhileClosing,"dead mailbox still accepts writes");
            }finally{old.releaseClose.countDown();}
            for(String name:new String[]{"reader","writer"}){
                java.lang.reflect.Field field=LinkMailbox.class.getDeclaredField(name);
                field.setAccessible(true);
                Thread worker=(Thread)field.get(old.mailbox);
                worker.join(2000);
                check(!worker.isAlive(),"worker did not finish after "+name);
            }
            check(uncaught.get()==null,"backend permission or I/O failure escaped to uncaught handler: "+uncaught.get());
            // 2. Model owner detecting !isOpen and queueing identity-scoped linkLost.
            LinkMailbox failed=old.mailbox;
            Runnable queuedLoss=()->{
                if(current.compareAndSet(failed,null)){
                    try{failed.close();}catch(IOException e){throw new AssertionError(e);}
                }
            };
            check(current.get()==failed,"mailbox does not detach Activity/owner by itself");
            // 3. Explicit owner teardown and replacement precede the queued callback.
            current.set(null);failed.close();
            fresh=new Backend(false,false);fresh.releaseClose.countDown();
            await(fresh.readStarted,"replacement reader did not start");
            current.set(fresh.mailbox);
            queuedLoss.run();
            check(current.get()==fresh.mailbox&&fresh.mailbox.isOpen()&&fresh.closeCount.get()==0,
                "old failure notified after replacement incorrectly stopped it");
            failed.close();
            check(old.closeCount.get()==1,"failure and late owner closed backend twice");
        }finally{
            if(old!=null){old.releaseClose.countDown();old.mailbox.close();}
            if(fresh!=null)fresh.mailbox.close();
            Thread.setDefaultUncaughtExceptionHandler(prior);
        }
    }
    public static void main(String[] args)throws Exception{
        lateAfterDestroy();replaced();permissionFailure();acceptedButNotAttached();
        activeRevocation(false,false);activeRevocation(false,true);
        activeRevocation(true,false);activeRevocation(true,true);
        System.out.println("PASS active backend-fault contract: caught I/O and permission failures, exactly-once close in read/write");
        System.out.println("PASS link lifecycle contract: late UI/worker callbacks, stale identities, revocation failure, exactly-once underlying close");
    }
}
