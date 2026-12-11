package com.gitsnup.mgbaandroid;

import java.io.InputStream;
import java.net.InetAddress;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.security.KeyStore;
import java.security.cert.X509Certificate;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import javax.net.ssl.KeyManagerFactory;
import static com.gitsnup.mgbaandroid.DirectLinkHostTest.*;

/** Host only: same actual cores and owner instances across two pinned TLS sockets. */
public final class RecoveryNativeHoldout {
    private static final String SESSION="synthetic-session", PEER="role-pair";
    private static final class Mailbox implements DirectLinkOwner.Channel {
        final DirectLanChannel live;
        final long generation;
        final AtomicInteger rejected=new AtomicInteger();
        final ArrayBlockingQueue<DirectLinkOwner.Packet> extra=new ArrayBlockingQueue<>(2);
        Mailbox(DirectLanWire w,long generation){live=new DirectLanChannel(w);this.generation=generation;}
        boolean delayed(long from,DirectLinkOwner.Packet payload){
            if(from!=generation || live.isClosed()){rejected.incrementAndGet();return false;}
            return extra.offer(payload);
        }
        @Override public boolean send(DirectLinkOwner.Packet packet){return live.send(packet);}
        @Override public DirectLinkOwner.Packet poll(){
            DirectLinkOwner.Packet payload=extra.poll();
            return payload==null?live.poll():payload;
        }
        @Override public boolean isClosed(){return live.isClosed();}
        @Override public void close(){live.close();extra.clear();}
    }
    private static final class Pair implements AutoCloseable {
        final DirectLanTls.Host listen;
        final DirectLanWire host,guest;
        Pair(KeyManagerFactory km,X509Certificate certificate,ExecutorService jobs)throws Exception{
            listen=new DirectLanTls.Host(InetAddress.getLoopbackAddress(),km.getKeyManagers(),certificate,true);
            Future<DirectLanTls.AuthorizedStream> accepted=jobs.submit(()->listen.acceptChannel(()->true));
            guest=new DirectLanWire(DirectLanTls.joinChannel(DirectLanTls.parse(listen.invite.encode(),true)));
            host=new DirectLanWire(accepted.get(5,TimeUnit.SECONDS));
        }
        @Override public void close() throws Exception{host.close();guest.close();listen.close();}
    }
    private static final class Cut {
        final CyclicBarrier oldIdle=new CyclicBarrier(3);
        final CountDownLatch resume=new CountDownLatch(1);
        final CyclicBarrier newBound=new CyclicBarrier(2),newDone=new CyclicBarrier(2);
        volatile Pair fresh;
    }
    private static int stat(long core,int which){return read(core,BASE+4*which,4);}
    private static void player(String rom,int side,Pair old,Cut c)throws Exception{
        DirectLinkOwner owner=new DirectLinkOwner();
        long core=open(rom);
        check(core!=0,"native core open");
        try{
            check(owner.start(core,side,new DirectLanChannel(side==0?old.host:old.guest)),"old TLS owner starts");
            long before=cycles(core);
            c.oldIdle.await(4,TimeUnit.SECONDS);
            check(c.resume.await(5,TimeUnit.SECONDS),"fresh transport availability");
            check(cycles(core)==before && stat(core,2)==0,"old idle fence holds without native progress");
            int[] pixels=new int[LEN];
            check(owner.render(core,0,pixels,0)==DirectLinkOwner.SOLO,"old EOF retires native owner");
            check(cycles(core)==before,"retire does not fabricate native progress");
            SafeRecoveryWindow admission=SafeRecoveryWindow.open(1,0,10,500,SESSION,PEER,true,false,false,false);
            check(admission!=null && admission.fresh(100,2,0,SESSION,PEER,true,true,true,true)==
                SafeRecoveryWindow.Result.NEW_CLEAN_EPOCH,"new epoch narrow boundary admission");
            Mailbox fresh=new Mailbox(side==0?c.fresh.host:c.fresh.guest,2);
            // Its serial epoch, round and baud could match the new owner.
            // Lease provenance, not the legacy payload's epoch, fences it.
            int kind=side==0?DirectLinkOwner.ANSWER:DirectLinkOwner.OFFER;
            DirectLinkOwner.Packet late=new DirectLinkOwner.Packet(kind,1,1,0xdead,0);
            check(late.valid()&&!fresh.delayed(1,late)&&fresh.rejected.get()==1,
                "late application callback from old socket rejected");
            check(owner.start(core,side,fresh),"same native owner starts a new clean cable");
            c.newBound.await(5,TimeUnit.SECONDS);
            long start=System.nanoTime();
            while(System.nanoTime()-start<TimeUnit.SECONDS.toNanos(8)){
                int frame=owner.render(core,0,pixels,TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-start));
                check(frame!=DirectLinkOwner.SOLO && stat(core,4)==0,"no stale serial word reached native game");
                if(stat(core,7)==1){
                    check(stat(core,2)==8&&stat(core,6)==255,"fresh exact transfers both epochs");
                    check(read(core,0x0e000008,1)==(side==0?0x62:0xae),"local private SRAM correct");
                    check(admission.fresh(110,2,0,SESSION,PEER,true,true,true,true)==SafeRecoveryWindow.Result.REFUSED,
                        "no duplicate admission");
                    c.newDone.await(5,TimeUnit.SECONDS);
                    return;
                }
                Thread.sleep(frame>=0?15:1);
            }
            throw new AssertionError("clean epoch did not complete");
        } finally {owner.stop();close(core);}
    }
    private static void uncertain(String rom,int role,Pair old,CountDownLatch began,CountDownLatch held,
                                  CountDownLatch committed,CountDownLatch stopped)throws Exception{
        DirectLinkOwner owner=new DirectLinkOwner();
        long core=open(rom);
        check(core!=0,"negative native core open");
        DirectLanChannel live=new DirectLanChannel(role==0?old.host:old.guest);
        DirectLinkOwner.Channel wire=new DirectLinkOwner.Channel(){
            public boolean send(DirectLinkOwner.Packet p){
                if(role==1&&p.kind==DirectLinkOwner.ANSWER){held.countDown();return true;}
                return live.send(p);
            }
            public DirectLinkOwner.Packet poll(){return live.poll();}
            public boolean isClosed(){return live.isClosed();}
            public void close(){live.close();}
        };
        try{
            check(owner.start(core,role,wire),"negative owner starts");
            began.countDown();
            check(began.await(5,TimeUnit.SECONDS),"both negative owners");
            int[] pixels=new int[LEN];
            long start=System.nanoTime();
            while(System.nanoTime()-start<TimeUnit.SECONDS.toNanos(7)){
                int frame=owner.render(core,0,pixels,TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-start));
                if(frame==DirectLinkOwner.SOLO){
                    check(role==1 && held.getCount()==0 && stopped.await(3,TimeUnit.SECONDS),
                          "connection closed before uncertainty fence");
                    return;
                }
                if(held.getCount()==0 && role==0){
                    check(frame==DirectLinkOwner.PENDING&&stat(core,2)==0,"host waits before answer is delivered");
                    check(committed.await(4,TimeUnit.SECONDS),"guest never committed the offered word");
                    check(stat(core,2)==0,"host never saw a cable acknowledgement from guest");
                    check(SafeRecoveryWindow.open(1,0,10,500,SESSION,PEER,true,true,false,false)==null,
                          "guest IRQ does not prove remote commit; recovery must refuse");
                    old.host.close();old.guest.close();stopped.countDown();
                    check(owner.render(core,0,pixels,10)==DirectLinkOwner.SOLO && stat(core,2)==0,
                          "cut retires host without manufacturing a result");
                    return;
                }
                if(role==1&&stat(core,2)==1){
                    check(held.getCount()==0&&stat(core,6)==1&&stat(core,4)==0,
                          "guest consumed actual offered word/native IRQ before ANSWER leaves");
                    committed.countDown();
                    check(stopped.await(4,TimeUnit.SECONDS),"host did not cut at the asymmetric barrier");
                    check(owner.render(core,0,pixels,10)==DirectLinkOwner.SOLO&&stat(core,2)==1,
                          "teardown preserves one already committed guest result, not replay or rollback");
                    return;
                }
                Thread.sleep(frame>=0?15:1);
            }
            throw new AssertionError("missing actual native withheld answer");
        }finally{owner.stop();close(core);}
    }
    private static void jointUnsealed(String rom,int role,Pair old,CyclicBarrier both,
                                      CountDownLatch cut)throws Exception{
        DirectLinkOwner owner=new DirectLinkOwner();
        long core=open(rom);
        check(core!=0,"joint cutoff core open");
        try{
            check(owner.start(core,role,new DirectLanChannel(role==0?old.host:old.guest)),"joint cutoff owner starts");
            int[] pixels=new int[LEN];
            long start=System.nanoTime();
            while(System.nanoTime()-start<TimeUnit.SECONDS.toNanos(8)){
                int frame=owner.render(core,0,pixels,TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-start));
                check(frame!=DirectLinkOwner.SOLO&&stat(core,4)==0,"joint cutoff fixture errors before first IRQ");
                if(stat(core,2)!=0){
                    check(stat(core,2)==1&&stat(core,6)==1,"one exact IRQ and data observation on this owner");
                    long paused=cycles(core);
                    both.await(5,TimeUnit.SECONDS);
                    check(cut.await(5,TimeUnit.SECONDS),"cut before any bilateral seal");
                    check(owner.render(core,0,pixels,10)==DirectLinkOwner.SOLO&&stat(core,2)==1&&cycles(core)==paused,
                          "observed native IRQ retained exactly once without more game progress");
                    return;
                }
                Thread.sleep(frame>=0?15:1);
            }
            throw new AssertionError("both sides must commit prior to cutoff");
        }finally{owner.stop();close(core);}
    }
    private static void jointCutoff(String[] args,KeyManagerFactory km,X509Certificate cert,ExecutorService jobs)throws Exception{
        CyclicBarrier both=new CyclicBarrier(3);
        CountDownLatch cut=new CountDownLatch(1);
        try(Pair old=new Pair(km,cert,jobs)){
            Future<?> a=jobs.submit(()->{jointUnsealed(args[4],0,old,both,cut);return null;});
            Future<?> b=jobs.submit(()->{jointUnsealed(args[5],1,old,both,cut);return null;});
            both.await(8,TimeUnit.SECONDS);
            old.host.close();old.guest.close();
            cut.countDown();
            a.get(6,TimeUnit.SECONDS);b.get(6,TimeUnit.SECONDS);
        }finally{cut.countDown();}
        try(DirectLanTls.Host wrong=new DirectLanTls.Host(InetAddress.getLoopbackAddress(),km.getKeyManagers(),cert,true)){
            AtomicInteger prompted=new AtomicInteger();
            Future<DirectLanTls.AuthorizedStream> rejected=jobs.submit(()->wrong.acceptChannel(()->{
                prompted.incrementAndGet();return true;
            }));
            String[] parts=wrong.invite.encode().split(":",-1);
            parts[3]=(parts[3].charAt(0)=='A'?"B":"A")+parts[3].substring(1);
            try(DirectLanTls.AuthorizedStream unexpected=DirectLanTls.joinChannel(DirectLanTls.parse(String.join(":",parts),true))){
                throw new AssertionError("different certificate pin accepted");
            }catch(javax.net.ssl.SSLHandshakeException expected){/* leaf pin mismatch before consent */}
            try{rejected.get(5,TimeUnit.SECONDS);throw new AssertionError("wrong pin reached handoff");}
            catch(ExecutionException expected){check(expected.getCause() instanceof java.io.IOException,"TLS refusal");}
            check(prompted.get()==0,"different pin never prompts an owner");
        }
        // Run under a distinct pinned TLS session. These two separate
        // fixture values are deliberately confirmation of the observations,
        // not wire-format fields or declarations of an old bilateral seal.
        try(DirectLanTls.Host retry=new DirectLanTls.Host(InetAddress.getLoopbackAddress(),km.getKeyManagers(),cert,true)){
            Future<DirectLanTls.AuthorizedStream> accepted=jobs.submit(()->retry.acceptChannel(()->true));
            try(DirectLanTls.AuthorizedStream g=DirectLanTls.joinChannel(DirectLanTls.parse(retry.invite.encode(),true));
                DirectLanTls.AuthorizedStream h=accepted.get(5,TimeUnit.SECONDS)){
                g.output().write(0x61);g.output().flush();
                check(h.input().read()==0x61,"first freshly authenticated observation");
                check(SafeRecoveryWindow.open(1,1,10,500,SESSION,PEER,false,false,false,false)==null,
                      "a single witness never creates a lost old seal");
                h.output().write(0x62);h.output().flush();
                check(g.input().read()==0x62,"second freshly authenticated observation");
                check(SafeRecoveryWindow.open(1,1,10,500,SESSION,PEER,false,false,false,false)==null,
                      "both witnesses of old results are still not a bilateral idle seal");
                check(SafeRecoveryWindow.open(1,1,10,500,SESSION,PEER,true,false,true,false)==null,
                      "even a retained seal cannot authorize retained work");
            }
        }
        System.out.println("PASS both native IRQs survive cut; fresh TLS witnesses do not replace lost idle seal or clear pending work");
    }
    public static void main(String[] args)throws Exception{
        System.load(args[0]);
        KeyStore store=KeyStore.getInstance("PKCS12");
        char[] pass="lab-only-password".toCharArray();
        try(InputStream in=Files.newInputStream(Paths.get(args[1]))){store.load(in,pass);}
        KeyManagerFactory km=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
        km.init(store,pass);
        X509Certificate certificate=(X509Certificate)store.getCertificate("test");
        ExecutorService jobs=Executors.newFixedThreadPool(4);
        jointCutoff(args,km,certificate,jobs);
        Cut c=new Cut();
        try(Pair old=new Pair(km,certificate,jobs)){
            Future<?> a=jobs.submit(()->{player(args[2],0,old,c);return null;});
            Future<?> b=jobs.submit(()->{player(args[3],1,old,c);return null;});
            c.oldIdle.await(5,TimeUnit.SECONDS);
            old.host.close();old.guest.close();
            try(Pair fresh=new Pair(km,certificate,jobs)){
                c.fresh=fresh;c.resume.countDown();
                a.get(12,TimeUnit.SECONDS);b.get(12,TimeUnit.SECONDS);
            }
            System.out.println("PASS two unchanged JNI owners: fresh pinned TLS and eight exact transfers; prior lease bytes fenced before core");
            try(Pair negative=new Pair(km,certificate,jobs)){
                CountDownLatch began=new CountDownLatch(2),held=new CountDownLatch(1),committed=new CountDownLatch(1),stopped=new CountDownLatch(1);
                Future<?> a2=jobs.submit(()->{uncertain(args[4],0,negative,began,held,committed,stopped);return null;});
                Future<?> b2=jobs.submit(()->{uncertain(args[5],1,negative,began,held,committed,stopped);return null;});
                a2.get(9,TimeUnit.SECONDS);b2.get(9,TimeUnit.SECONDS);
                System.out.println("PASS guest commits native IRQ while ANSWER stays off wire; no false host IRQ or recovery");
            }
        }finally{jobs.shutdownNow();}
    }
}
