package com.gitsnup.mgbaandroid;

import java.io.InputStream;
import java.lang.reflect.Field;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.security.KeyStore;
import java.security.SecureRandom;
import java.security.cert.X509Certificate;
import java.util.Arrays;
import java.util.zip.CRC32;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import javax.net.ssl.KeyManagerFactory;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLEngine;
import javax.net.ssl.TrustManagerFactory;
import static com.gitsnup.mgbaandroid.DirectLinkHostTest.*;

/** Rejoin the exact native cores over a fresh authenticated wire after peer FIN. */
public final class DirectLinkTlsReconnectProbe {
    private static final long START_NS=System.nanoTime();
    private static long now(){return TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-START_NS);}
    private static DirectLanWire[] pair(KeyManagerFactory keys,X509Certificate cert,ExecutorService workers,
                                       AtomicInteger approvals)throws Exception {
        InetAddress loopback=InetAddress.getByAddress(new byte[]{127,0,0,1});
        try(DirectLanTls.Host h=new DirectLanTls.Host(loopback,keys.getKeyManagers(),cert,true)){
            Future<DirectLanTls.AuthorizedStream> accepted=workers.submit(()->h.acceptChannel(()->{
                approvals.incrementAndGet();return true;
            }));
            DirectLanTls.AuthorizedStream guest=null;
            try{
                guest=DirectLanTls.joinChannel(DirectLanTls.parse(h.invite.encode(),true));
                DirectLanTls.AuthorizedStream host=accepted.get(8,TimeUnit.SECONDS);
                return new DirectLanWire[]{new DirectLanWire(host),new DirectLanWire(guest)};
            }catch(Exception failure){
                accepted.cancel(true);
                if(guest!=null)guest.close();
                throw failure;
            }
        }
    }
    private static void readyFrames(DirectLinkOwner[] owners,long[] cores,int[][] pixels,int[] minimum)throws Exception{
        int[] shown={-1,-1};
        long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
        while(System.nanoTime()<deadline){
            for(int side=0;side<2;side++){
                int frame=owners[side].render(cores[side],0,pixels[side],now());
                check(frame!=DirectLinkOwner.SOLO,"native Link retired: "+owners[side].status());
                if(frame>=0)shown[side]=frame;
            }
            if(shown[0]>minimum[0]&&shown[1]>minimum[1]
                    &&owners[0].status().startsWith("Cable listo")&&owners[1].status().startsWith("Cable listo"))
                return;
            Thread.sleep(1);
        }
        throw new AssertionError("both cores must reach multiplayer readiness and publish frames: "
                +owners[0].status()+" / "+owners[1].status()+" regs="
                +Integer.toHexString(read(cores[0],0x04000128,2))+","+Integer.toHexString(read(cores[1],0x04000128,2)));
    }
    private static void expectMultiplayerReadyPins(long[] cores,boolean ready){
        for(int side=0;side<2;side++){
            int sio=read(cores[side],SIOCNT,2),rcnt=read(cores[side],0x04000134,2);
            check((sio&0x3000)==0x2000&&((sio&0x08)!=0)==ready&&((rcnt&0x02)!=0)==ready,
                "multiplayer ready must match RCNT.SD on side "+side+" (SIOCNT="
                    +Integer.toHexString(sio)+", RCNT="+Integer.toHexString(rcnt)+")");
        }
    }
    private static void start(DirectLinkOwner[] owners,long[] cores,DirectLanWire[] wire){
        for(int side=0;side<2;side++){
            check(owners[side].start(cores[side],side,new DirectLanChannel(wire[side])),"native start failed");
            check(stateSave(cores[side])==5&&stateLoad(cores[side])==5,"Link must hold native save/state lock");
        }
    }
    private static final int SIOCNT=0x04000128, SIOMULTI0=0x04000120, SIOMULTI1=0x04000122, IF=0x04000202, IRQ=0x80;
    private static DirectLanWire.Event pendingOffer(DirectLinkOwner host,long core,int[] pixels,
                                                    DirectLanWire guest)throws Exception{
        long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
        while(System.nanoTime()<until){
            check(host.render(core,1,pixels,now())!=DirectLinkOwner.SOLO,"host left before sending the clock");
            DirectLanWire.Event event=guest.poll();
            if(event!=null&&event.kind==DirectLinkOwner.OFFER)return event;
            Thread.sleep(1);
        }
        throw new AssertionError("TLS peer never received timed native offer, SIOCNT="+Integer.toHexString(read(core,SIOCNT,2)));
    }
    // Stop rendering the host at the pending native clock while the guest
    // keeps running. Inspect but never consume the answer in the real TLS RX
    // queue, so a host receiving EOF has not accepted the word in its core.
    private static void guestCommitsBeforeHost(DirectLinkOwner[] owners,long[] cores,
                                                              int[][] pixels,DirectLanWire host)throws Exception{
        long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
        while((read(cores[0],SIOCNT,2)&0x80)==0&&System.nanoTime()<until){
            check(owners[0].render(cores[0],1,pixels[0],now())!=DirectLinkOwner.SOLO,"start late-cut host clock");
            check(owners[1].render(cores[1],0,pixels[1],now())!=DirectLinkOwner.SOLO,"late-cut guest active");
        }
        final long frozen=cycles(cores[0]);
        Field field=DirectLanWire.class.getDeclaredField("incoming");field.setAccessible(true);
        BlockingQueue<?> pending=(BlockingQueue<?>)field.get(host);
        DirectLanWire.Event answer=null;
        while(System.nanoTime()<until){
            check(owners[1].render(cores[1],0,pixels[1],now())!=DirectLinkOwner.SOLO,"guest reaches actual serial completion");
            Object next=pending.peek();
            if(next instanceof DirectLanWire.Event&&((DirectLanWire.Event)next).kind==DirectLinkOwner.ANSWER)
                answer=(DirectLanWire.Event)next;
            if(answer!=null&&read(cores[1],SIOMULTI0,2)==0x1357&&(read(cores[1],IF,2)&IRQ)!=0)break;
            Thread.sleep(1);
        }
        check(answer!=null&&answer.epoch==1&&answer.round==1&&answer.word==0x2468&&answer.baud==0,
                "typed unconsumed guest answer must be queued in the actual TLS host wire");
        check(read(cores[1],SIOMULTI0,2)==0x1357&&(read(cores[1],IF,2)&IRQ)!=0,
                "guest should have committed the word and its IRQ before this cut");
        check((read(cores[0],IF,2)&IRQ)==0&&(read(cores[0],SIOCNT,2)&0x80)!=0&&cycles(cores[0])==frozen,
                "host has not accepted the queued answer or advanced its pending CPU");
    }
    private static void orderedExitAfterAnswer(KeyManagerFactory keys,X509Certificate cert,
                                                ExecutorService workers,AtomicInteger approvals,
                                                String left,String right)throws Exception{
        final int initialApprovals=approvals.get();
        long[] cores={open(left),open(right)};
        DirectLinkOwner[] owners={new DirectLinkOwner(),new DirectLinkOwner()};
        int[][] pixels={new int[LEN],new int[LEN]};
        try{
            check(cores[0]!=0&&cores[1]!=0,"open ordered-exit carts");
            int[] solo={frameSolo(cores[0],0,pixels[0]),frameSolo(cores[1],0,pixels[1])};
            DirectLanWire[] first=pair(keys,cert,workers,approvals);
            try(DirectLanWire host=first[0];DirectLanWire guest=first[1]){
                start(owners,cores,first);
                readyFrames(owners,cores,pixels,solo);
                guestCommitsBeforeHost(owners,cores,pixels,host);

                // Precisely schedule the peer's protocol announcement on its
                // authenticated wire, after the authored cartridge's native reply.
                // Unlike a socket cut, the host must honor the preceding answer.
                check(guest.send(new DirectLanWire.Event(DirectLinkOwner.MODE,1,0,0,0)),
                        "schedule ordered voluntary departure");
                Field field=DirectLanWire.class.getDeclaredField("incoming");field.setAccessible(true);
                BlockingQueue<?> pending=(BlockingQueue<?>)field.get(host);
                long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(1);
                while(pending.size()<2&&System.nanoTime()<until)Thread.sleep(1);
                Object[] queued=pending.toArray();
                check(queued.length==2,"native answer and menu exit must share the same receive batch");
                DirectLanWire.Event answer=(DirectLanWire.Event)queued[0],exit=(DirectLanWire.Event)queued[1];
                check(answer.kind==DirectLinkOwner.ANSWER&&answer.epoch==1&&answer.round==1&&answer.word==0x2468
                        &&exit.kind==DirectLinkOwner.MODE&&exit.epoch==1&&exit.word==0,"wire ordering changed");
                int frame=-1;
                until=System.nanoTime()+TimeUnit.SECONDS.toNanos(2);
                while(System.nanoTime()<until&&(frame<0||!finished(cores[0],SIOMULTI1,0x2468))){
                    int result=owners[0].render(cores[0],0,pixels[0],now());
                    check(result!=DirectLinkOwner.SOLO,"host must keep the authorized wire");
                    if(result>=0)frame=result;
                    Thread.sleep(1);
                }
                check(frame>=0&&finished(cores[0],SIOMULTI1,0x2468),
                        "ordered MODE departure erased the preceding native word or IRQ");
                check(approvals.get()==initialApprovals+1&&!host.isClosed()&&!guest.isClosed()
                        &&stateSave(cores[0])==5,"voluntary departure must keep the authorized wire and active Link lock");
                System.out.println("PASS real TLS+JNI ordered departure in same batch: host publishes a frame with its preceding native word and IRQ");
            }
        }finally{
            for(int side=0;side<2;side++){
                owners[side].stop();if(cores[side]!=0)close(cores[side]);
            }
        }
    }

    private static BlockingQueue<?> incoming(DirectLanWire wire)throws Exception {
        Field field=DirectLanWire.class.getDeclaredField("incoming");
        field.setAccessible(true);
        return (BlockingQueue<?>)field.get(wire);
    }

    private static final class GuestCompletionWitness implements DirectLinkOwner.Core {
        final DirectLinkOwner.Core real=DirectLinkNative.API;
        boolean completedBeforeReset, answered;
        int cancellations, offers, firstAcceptedPhase=-1;
        public int begin(long c,long g,int r){return real.begin(c,g,r);}
        public boolean multi(long c){return real.multi(c);}
        public boolean peer(long c,long g,boolean m){return real.peer(c,g,m);}
        public int transfer(long c){return real.transfer(c);}
        public boolean take(long c,long[] e){
            boolean taken=real.take(c,e);
            if(taken&&e[3]==DirectLinkOwner.ANSWER)answered=true;
            return taken;
        }
        public boolean accept(long c,long g,DirectLinkOwner.Packet packet){
            boolean accepted=real.accept(c,g,packet);
            if(accepted&&packet.kind==DirectLinkOwner.OFFER){
                offers++;
                if(firstAcceptedPhase<0)firstAcceptedPhase=real.transfer(c);
            }
            return accepted;
        }
        public long work(long c,int keys,int budget,int[] pixels){return real.work(c,keys,budget,pixels);}
        public void cancel(long c){
            if(cancellations++==0)completedBeforeReset=finished(c,SIOMULTI0,0x1357);
            real.cancel(c);
        }
    }

    // The guest SEND latch was set before link admission. Its guarded first
    // OFFER is deferred unless a real guest CPU write has armed the sampler.
    private static void orderedExitAfterGuestOffer(KeyManagerFactory keys,X509Certificate cert,
                                             ExecutorService workers,AtomicInteger approvals,
                                             String left,String right,boolean armed)throws Exception{
        int before=approvals.get();
        long[] cores={open(left),open(right)};
        GuestCompletionWitness witness=new GuestCompletionWitness();
        DirectLinkOwner[] owners={new DirectLinkOwner(),new DirectLinkOwner(witness)};
        int[][] pixels={new int[LEN],new int[LEN]};
        try{
            check(cores[0]!=0&&cores[1]!=0,"open ordered-offer carts");
            int[] solo={frameSolo(cores[0],0,pixels[0]),frameSolo(cores[1],0,pixels[1])};
            DirectLanWire[] pair=pair(keys,cert,workers,approvals);
            try(DirectLanWire host=pair[0];DirectLanWire guest=pair[1]){
                start(owners,cores,pair);
                readyFrames(owners,cores,pixels,solo);
                if(armed){
                    long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(2);
                    while(read(cores[1],0x0400012a,2)!=0x2469&&System.nanoTime()<until){
                        check(owners[1].render(cores[1],2,pixels[1],now())!=DirectLinkOwner.SOLO,
                                "guest must stay linked while latching a distinct SEND word");
                    }
                    check(read(cores[1],0x0400012a,2)==0x2469,"guest CPU did not arm the next native clock");
                    for(int n=0;n<14;n++)check(host.send(new DirectLanWire.Event(DirectLinkOwner.MODE,1,0,1,0)),
                            "queue same-epoch readiness prefix");
                }
                BlockingQueue<?> guestRx=incoming(guest);
                long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(2);
                final int prefix=armed?14:0;
                while(guestRx.size()<=prefix&&System.nanoTime()<until){
                    check(owners[0].render(cores[0],1,pixels[0],now())!=DirectLinkOwner.SOLO,
                            "host must park behind the native offer");
                    Thread.sleep(1);
                }
                Object[] beforeExit=guestRx.toArray();
                check(beforeExit.length==prefix+1,"no real native offer after readiness prefix");
                for(int n=0;n<prefix;n++){
                    DirectLanWire.Event mode=(DirectLanWire.Event)beforeExit[n];
                    check(mode.kind==DirectLinkOwner.MODE&&mode.epoch==1&&mode.word==1,"readiness prefix not FIFO");
                }
                DirectLanWire.Event offer=(DirectLanWire.Event)beforeExit[prefix];
                check(offer.kind==DirectLinkOwner.OFFER&&offer.epoch==1&&offer.round==1
                        &&offer.word==0x1357&&offer.baud==0,"wrong pending guest clock");
                long frozen=cycles(cores[0]); // host is intentionally not rendered again
                check(host.send(new DirectLanWire.Event(DirectLinkOwner.MODE,1,0,0,0)),
                        "schedule ordered host menu departure");
                until=System.nanoTime()+TimeUnit.SECONDS.toNanos(1);
                while(guestRx.size()<prefix+2&&System.nanoTime()<until)Thread.sleep(1);
                Object[] batch=guestRx.toArray();
                check(batch.length==prefix+2&&batch[prefix]==offer&&batch[prefix+1] instanceof DirectLanWire.Event,
                        "offer and peer departure must be resident in a single receive batch");
                DirectLanWire.Event exit=(DirectLanWire.Event)batch[prefix+1];
                check(exit.kind==DirectLinkOwner.MODE&&exit.epoch==1&&exit.word==0,"wrong departure");

                BlockingQueue<?> hostRx=incoming(host);
                int shown=-1;
                until=System.nanoTime()+TimeUnit.SECONDS.toNanos(2);
                while(System.nanoTime()<until){
                    int frame=owners[1].render(cores[1],0,pixels[1],now());
                    check(frame!=DirectLinkOwner.SOLO,"ordered peer departure must retain the guest wire");
                    if(frame>=0)shown=frame;
                    if(shown>=0&&hostRx.size()>=(armed?2:1))break;
                    Thread.sleep(1);
                }
                Object[] returned=hostRx.toArray();
                check(witness.offers==1&&witness.firstAcceptedPhase==(armed?2:1)&&witness.cancellations==1
                        &&witness.completedBeforeReset==armed&&witness.answered==armed,
                        "peer departure must preserve a scheduled guest clock, not a deferred one");
                check(shown>=0&&returned.length==(armed?2:1),"wrong native output count after peer departure");
                if(armed){
                    DirectLanWire.Event answer=(DirectLanWire.Event)returned[0];
                    check(answer.kind==DirectLinkOwner.ANSWER&&answer.epoch==1&&answer.round==1
                            &&answer.word==0x2469&&answer.baud==0,"native answer must leave first on the old epoch exactly once");
                }
                DirectLanWire.Event mode=(DirectLanWire.Event)returned[armed?1:0];
                check(mode.kind==DirectLinkOwner.MODE&&mode.epoch==2&&mode.word==1,
                        "guest failed to announce the new epoch without stale reply");
                if(armed){
                    check(finished(cores[1],SIOMULTI0,0x1357),"guest scheduled word and IRQ must survive reset");
                }else{
                    check((read(cores[1],IF,2)&IRQ)==0&&read(cores[1],SIOMULTI0,2)!=0x1357,
                            "guest must not fabricate a word or IRQ for its deferred offer");
                }
                check((read(cores[0],SIOCNT,2)&0x80)!=0&&(read(cores[0],IF,2)&IRQ)==0
                        &&cycles(cores[0])==frozen,"parked host must not advance or consume the answer");
                check(!host.isClosed()&&!guest.isClosed()&&approvals.get()==before+1&&stateSave(cores[1])==5,
                        "ordered departure must retain the authenticated guest session and save lock");
                System.out.println(armed
                        ?"PASS real TLS+JNI armed guest at full ordered RX batch: exact answer, word and IRQ precede epoch reset"
                        :"PASS real TLS+JNI ordered deferred offer and peer departure: no word, IRQ, or reply; next epoch retains the approved wire");
            }
        }finally{
            for(int side=0;side<2;side++){
                owners[side].stop();if(cores[side]!=0)close(cores[side]);
            }
        }
    }

    private static void interruptedTransferThenFreshClock(KeyManagerFactory keys,X509Certificate cert,
                                                          ExecutorService workers,AtomicInteger approvals,
                                                          String left,String right,boolean lateCut)throws Exception{
        int initialApprovals=approvals.get();
        long[] cores={open(left),open(right)};
        DirectLinkOwner[] owners={new DirectLinkOwner(),new DirectLinkOwner()};
        int[][] pixels={new int[LEN],new int[LEN]};
        try{
            check(cores[0]!=0&&cores[1]!=0,"open transfer fixtures");
            int[] solo={frameSolo(cores[0],0,pixels[0]),frameSolo(cores[1],0,pixels[1])};
            DirectLanWire[] first=pair(keys,cert,workers,approvals);
            try(DirectLanWire retiredHost=first[0];DirectLanWire retiredGuest=first[1]){
                start(owners,cores,first);
                readyFrames(owners,cores,pixels,solo);
                long frozen;
                if(lateCut){
                    guestCommitsBeforeHost(owners,cores,pixels,retiredHost);
                    frozen=cycles(cores[0]);
                }else{
                    DirectLanWire.Event offer=pendingOffer(owners[0],cores[0],pixels[0],retiredGuest);
                    check(offer.epoch==1&&offer.round==1&&offer.word==0x1357&&offer.baud==0,"outbound native word");
                    frozen=cycles(cores[0]);
                    check((read(cores[0],SIOCNT,2)&0x80)!=0&&(read(cores[0],IF,2)&IRQ)==0,
                            "host must have a busy, uncompleted serial clock");
                    check(owners[0].render(cores[0],1,pixels[0],now())==DirectLinkOwner.PENDING
                            &&cycles(cores[0])==frozen,"host must park at the real pending clock");
                    // Early cut: the guest saw the OFFER but did not feed it to its core.
                }
                retiredGuest.close();
                long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                while(!retiredHost.isClosed()&&System.nanoTime()<until)Thread.sleep(1);
                check(retiredHost.isClosed()&&retiredHost.poll()==null&&owners[0].render(cores[0],0,pixels[0],now())==DirectLinkOwner.SOLO,
                        "host must retire after actual peer socket loss");
                check((read(cores[0],SIOCNT,2)&0x80)==0&&(read(cores[0],IF,2)&IRQ)==0
                        &&read(cores[0],SIOMULTI1,2)!=0x2468&&cycles(cores[0])==frozen,
                        "cancellation fabricated a guest word, serial IRQ, or extra CPU work");
                check(owners[1].render(cores[1],0,pixels[1],now())==DirectLinkOwner.SOLO,
                        "closed guest transport must retire");
                if(lateCut)check(read(cores[1],SIOMULTI0,2)==0x1357&&(read(cores[1],IF,2)&IRQ)!=0,
                        "cannot roll back the already committed guest word/IRQ on an asymmetric cut");
                for(int side=0;side<2;side++){
                    solo[side]=frameSolo(cores[side],0,pixels[side]);
                    check(solo[side]>=0&&stateSave(cores[side])==0,"resume local frames and saves");
                }
                DirectLanWire[] fresh=pair(keys,cert,workers,approvals);
                try(DirectLanWire freshHost=fresh[0];DirectLanWire freshGuest=fresh[1]){
                    start(owners,cores,fresh);
                    readyFrames(owners,cores,pixels,solo);
                    long end=System.nanoTime()+TimeUnit.SECONDS.toNanos(4);
                    boolean completed=false;
                    while(System.nanoTime()<end){
                        check(owners[0].render(cores[0],1,pixels[0],now())!=DirectLinkOwner.SOLO,
                                "fresh host retired: "+owners[0].status());
                        check(owners[1].render(cores[1],0,pixels[1],now())!=DirectLinkOwner.SOLO,
                                "fresh guest retired: "+owners[1].status());
                        if(read(cores[0],SIOMULTI1,2)==0x2468&&(read(cores[0],IF,2)&IRQ)!=0){
                            completed=true;break;
                        }
                        Thread.sleep(1);
                    }
                    check(completed&&approvals.get()==initialApprovals+2&&!freshHost.isClosed()&&!freshGuest.isClosed(),
                            "fresh authenticated transfer did not complete: guest word="
                            +Integer.toHexString(read(cores[0],SIOMULTI1,2))+" IF="
                            +Integer.toHexString(read(cores[0],IF,2))+" SIOCNT="
                            +Integer.toHexString(read(cores[0],SIOCNT,2))+" status="+owners[0].status()
                            +" / "+owners[1].status());
                    owners[0].stop();owners[1].stop();
                }
            }
            System.out.println(lateCut
                ?"PASS real TLS+JNI asymmetric cut: guest completion persists; old queued answer cannot commit on host; fresh transfer succeeds"
                :"PASS real TLS+JNI pending transfer: no stale IRQ or guest word after cut; fresh wire completes its own clock");
        }finally{
            for(int side=0;side<2;side++){
                owners[side].stop();if(cores[side]!=0)close(cores[side]);
            }
        }
    }
    /** Only schedules the two local owners; the reply still travels over actual TLS. */
    private static final class AfterAnswer implements DirectLinkOwner.Channel {
        final DirectLinkOwner.Channel wire;
        Runnable delivered;
        int answers;
        AfterAnswer(DirectLanWire wire){this.wire=new DirectLanChannel(wire);}
        @Override public boolean send(DirectLinkOwner.Packet packet){
            if(!wire.send(packet))return false;
            if(packet.kind==DirectLinkOwner.ANSWER){
                check(++answers==1&&packet.epoch==1&&packet.round==1&&packet.word==0x2468&&packet.baud==0,
                        "guest must send exactly the first native answer");
                delivered.run();
            }
            return true;
        }
        @Override public DirectLinkOwner.Packet poll(){return wire.poll();}
        @Override public boolean isClosed(){return wire.isClosed();}
        @Override public void close(){wire.close();}
    }

    private static void hostCommitsBeforeGuest(KeyManagerFactory keys,X509Certificate cert,
                                                ExecutorService workers,AtomicInteger approvals,
                                                String left,String right)throws Exception{
        final int initialApprovals=approvals.get();
        long[] cores={open(left),open(right)};
        DirectLinkOwner[] owners={new DirectLinkOwner(),new DirectLinkOwner()};
        int[][] pixels={new int[LEN],new int[LEN]};
        try{
            check(cores[0]!=0&&cores[1]!=0,"open host-first fixtures");
            int[] solo={frameSolo(cores[0],0,pixels[0]),frameSolo(cores[1],0,pixels[1])};
            DirectLanWire[] first=pair(keys,cert,workers,approvals);
            try(DirectLanWire host=first[0];DirectLanWire guest=first[1]){
                AfterAnswer observe=new AfterAnswer(guest);
                long[] parkedGuest={-1};
                observe.delivered=()->{
                    parkedGuest[0]=cycles(cores[1]);
                    check((read(cores[1],SIOCNT,2)&0x80)!=0&&(read(cores[1],IF,2)&IRQ)==0,
                            "guest has sent the answer but has not committed its serial clock");
                    long end=System.nanoTime()+TimeUnit.SECONDS.toNanos(1);
                    while(System.nanoTime()<end&&!finished(cores[0],SIOMULTI1,0x2468)){
                        check(owners[0].render(cores[0],1,pixels[0],now())!=DirectLinkOwner.SOLO,
                                "host retired before committing the authenticated answer");
                        try{Thread.sleep(1);}catch(InterruptedException ex){Thread.currentThread().interrupt();throw new AssertionError(ex);}
                    }
                    check(finished(cores[0],SIOMULTI1,0x2468),"host must latch an actual guest word and raise serial IRQ");
                    host.close();
                    long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                    while(!guest.isClosed()&&System.nanoTime()<deadline){
                        try{Thread.sleep(1);}catch(InterruptedException ex){Thread.currentThread().interrupt();throw new AssertionError(ex);}
                    }
                    check(guest.isClosed(),"paused guest must observe actual socket closure from the host");
                };
                check(owners[0].start(cores[0],0,new DirectLanChannel(host))&&owners[1].start(cores[1],1,observe),
                        "both native cores should start");
                readyFrames(owners,cores,pixels,solo);
                long end=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                while(observe.answers==0&&System.nanoTime()<end){
                    check(owners[0].render(cores[0],1,pixels[0],now())!=DirectLinkOwner.SOLO,"start host native clock");
                    owners[1].render(cores[1],0,pixels[1],now());
                    Thread.sleep(1);
                }
                check(observe.answers==1&&parkedGuest[0]>=0,"host-first timing was exercised");
                check(owners[1].render(cores[1],0,pixels[1],now())==DirectLinkOwner.SOLO
                        &&owners[1].status().startsWith("Se perdió la conexión"),"guest must retire after EOF");
                check((read(cores[1],SIOCNT,2)&0x80)==0&&(read(cores[1],IF,2)&IRQ)==0
                        &&read(cores[1],SIOMULTI0,2)!=0x1357&&cycles(cores[1])==parkedGuest[0],
                        "retirement fabricated the missing guest clock, serial IRQ or CPU work");
                check(owners[0].render(cores[0],0,pixels[0],now())==DirectLinkOwner.SOLO
                        &&finished(cores[0],SIOMULTI1,0x2468),"already committed host state must not be rolled back");
                for(int side=0;side<2;side++){
                    solo[side]=frameSolo(cores[side],0,pixels[side]);
                    check(solo[side]>=0&&stateSave(cores[side])==0,"both local cores resume and save");
                }
                DirectLanWire[] fresh=pair(keys,cert,workers,approvals);
                try(DirectLanWire freshHost=fresh[0];DirectLanWire freshGuest=fresh[1]){
                    start(owners,cores,fresh);
                    readyFrames(owners,cores,pixels,solo);
                    long finishBy=System.nanoTime()+TimeUnit.SECONDS.toNanos(4);
                    boolean completed=false;
                    while(System.nanoTime()<finishBy){
                        check(owners[0].render(cores[0],1,pixels[0],now())!=DirectLinkOwner.SOLO,"fresh host retired");
                        check(owners[1].render(cores[1],0,pixels[1],now())!=DirectLinkOwner.SOLO,"fresh guest retired");
                        if(owners[0].status().startsWith("Intercambiando")&&owners[1].status().startsWith("Intercambiando")
                                &&finished(cores[0],SIOMULTI1,0x2468)&&finished(cores[1],SIOMULTI0,0x1357)
                                &&(read(cores[0],SIOCNT,2)&0x80)==0){completed=true;break;}
                        Thread.sleep(1);
                    }
                    check(completed&&approvals.get()==initialApprovals+2&&!freshHost.isClosed()&&!freshGuest.isClosed(),
                            "fresh wire requires both real clocks and its own explicit approval");
                    owners[0].stop();owners[1].stop();
                }
            }
            System.out.println("PASS real TLS+JNI host-first cut: host clock persists; guest cancels without fabricated completion; fresh exchange completes both");
        }finally{
            for(int side=0;side<2;side++){
                owners[side].stop();if(cores[side]!=0)close(cores[side]);
            }
        }
    }
    private static String clockFixture(String template,int role,int speed,int roundSpeed)throws Exception{
        Path origin=Paths.get(template);
        Path fixture=origin.resolveSibling("baud-"+roundSpeed+"-"+role+".gba");
        byte[] rom=Files.readAllBytes(origin);
        ByteBuffer code=ByteBuffer.wrap(rom).order(ByteOrder.LITTLE_ENDIAN);
        // Preserve the authored instruction that loads IRQ+MULTI; set
        // a different SIOCNT baud locally before its unchanged store.
        int[] init=role==0?new int[]{3,13}:new int[]{3};
        for(int i:init){
            int load=0xc0+4*i,write=load+4;
            check(code.getInt(load)==0xe3a01a06,"known IRQ+MULTI instruction");
            int store=code.getInt(write);
            if(i==13){check(store==0xe3811080,"known clock-start OR");code.putInt(write,store|speed);}
            else check(store==0xe1c010b0,"known SIOCNT store");
        }
        // ARM immediate cannot combine the high MODE bits with low baud.
        // Execute MOV then ORR using a small trampoline in unused fixture
        // space; never shift a branch or a literal in the authored code.
        int pc=0xc0+12,helper=0x160;
        check(code.getInt(helper)==0&&code.getInt(helper+4)==0&&code.getInt(helper+8)==0,
                "clock fixture trampoline may use only empty space");
        code.putInt(pc,0xea000000|((helper-pc-8)/4&0xffffff));
        code.putInt(helper,0xe3a01a06);
        code.putInt(helper+4,0xe3811000|speed);
        code.putInt(helper+8,0xea000000|((pc+4-helper-16)/4&0xffffff));
        Files.write(fixture,rom);
        return fixture.toString();
    }

    private static void allNativeBauds(KeyManagerFactory keys,X509Certificate cert,ExecutorService workers,
                                        AtomicInteger approvals,String left,String right)throws Exception{
        for(int baud=0;baud<4;baud++){
            int guestBaud=(baud+1)&3,initial=approvals.get();
            long[] cores={open(clockFixture(left,0,baud,baud)),open(clockFixture(right,1,guestBaud,baud))};
            DirectLinkOwner[] owners={new DirectLinkOwner(),new DirectLinkOwner()};
            int[][] pixels={new int[LEN],new int[LEN]};
            try{
                check(cores[0]!=0&&cores[1]!=0,"open baud fixtures");
                int[] solo={frameSolo(cores[0],0,pixels[0]),frameSolo(cores[1],0,pixels[1])};
                DirectLanWire[] pair=pair(keys,cert,workers,approvals);
                try(DirectLanWire host=pair[0];DirectLanWire guest=pair[1]){
                    start(owners,cores,pair);
                    readyFrames(owners,cores,pixels,solo);
                    check((read(cores[0],SIOCNT,2)&3)==baud&&(read(cores[1],SIOCNT,2)&3)==guestBaud,
                            "real carts configure independent local clock speeds");
                    long when=now();
                    for(int i=0;i<10&&(read(cores[0],SIOCNT,2)&0x80)==0;i++)
                        check(owners[0].render(cores[0],1,pixels[0],when)!=DirectLinkOwner.SOLO,"start native clock");
                    check((read(cores[0],SIOCNT,2)&0x80)!=0,"parked native clock");
                    BlockingQueue<?> toGuest=incoming(guest),toHost=incoming(host);
                    long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                    while(toGuest.isEmpty()&&System.nanoTime()<until)Thread.sleep(1);
                    Object queued=toGuest.peek();
                    check(queued instanceof DirectLanWire.Event,"clock offer buffered");
                    DirectLanWire.Event offer=(DirectLanWire.Event)queued;
                    check(offer.kind==DirectLinkOwner.OFFER&&offer.epoch==1&&offer.round==1
                            &&offer.word==0x1357&&offer.baud==baud,"wire carries the actual host-selected rate");
                    long frozen=cycles(cores[0]);
                    check(guest.send(new DirectLanWire.Event(DirectLinkOwner.ANSWER,1,1,0x7777,guestBaud)),
                            "queue a same-round answer at the guest-selected rate");
                    until=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                    while(toHost.isEmpty()&&System.nanoTime()<until)Thread.sleep(1);
                    check(toHost.size()==1&&owners[0].render(cores[0],1,pixels[0],when)==DirectLinkOwner.PENDING
                            &&toHost.isEmpty()&&cycles(cores[0])==frozen&&(read(cores[0],IF,2)&IRQ)==0
                            &&read(cores[0],SIOMULTI1,2)!=0x7777&&stateSave(cores[0])==5,
                            "the wrong rate cannot release the native clock or save lock");
                    expectActualTransfer(owners,cores,pixels,0x1357);
                    check(approvals.get()==initial+1&&cycles(cores[0])>frozen&&!host.isClosed()&&!guest.isClosed(),
                            "the guest follows the offered rate and both complete on one approval");
                }
            }finally{
                for(int side=0;side<2;side++){
                    owners[side].stop();if(cores[side]!=0)close(cores[side]);
                }
            }
        }
        System.out.println("PASS TLS+JNI all four serial rates: differing guest SIOCNT does not override host rate; wrong rate cannot commit");
    }

    private static boolean finished(long core,int word,int expected){
        return read(core,word,2)==expected&&(read(core,IF,2)&IRQ)!=0;
    }
    private static final class SeenEpochs implements DirectLinkOwner.Channel {
        final DirectLinkOwner.Channel wire;
        final int kind;
        boolean leftOldMode,readyAgain,holdInbound;
        int firstWords,secondWords;
        SeenEpochs(DirectLanWire wire,int kind){this.wire=new DirectLanChannel(wire);this.kind=kind;}
        @Override public boolean send(DirectLinkOwner.Packet p){
            if(!wire.send(p))return false;
            if(p.kind==DirectLinkOwner.MODE){
                if(p.epoch==1&&p.word==0)leftOldMode=true;
                if(p.epoch==2&&p.word==1)readyAgain=true;
            }else if(p.kind==kind){
                check(p.round==1&&p.baud==0,"one fresh first clock per menu visit");
                if(p.epoch==1)firstWords++;
                else if(p.epoch==2)secondWords++;
                else throw new AssertionError("unexpected menu epoch "+p.epoch);
            }
            return true;
        }
        @Override public DirectLinkOwner.Packet poll(){return holdInbound?null:wire.poll();}
        @Override public boolean isClosed(){return wire.isClosed();}
        @Override public void close(){wire.close();}
    }
    private static void stepMenuPair(DirectLinkOwner[] owners,long[] cores,int[][] pixels,int hostKeys){
        check(owners[0].render(cores[0],hostKeys,pixels[0],now())!=DirectLinkOwner.SOLO,
                "host left retained menu wire: "+owners[0].status());
        check(owners[1].render(cores[1],0,pixels[1],now())!=DirectLinkOwner.SOLO,
                "guest left retained menu wire: "+owners[1].status());
    }
    private static void expectActualTransfer(DirectLinkOwner[] owners,long[] cores,int[][] pixels,int expected)
            throws Exception{
        long end=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
        while(System.nanoTime()<end){
            stepMenuPair(owners,cores,pixels,1);
            if(finished(cores[0],SIOMULTI1,0x2468)&&finished(cores[1],SIOMULTI0,expected))return;
            Thread.sleep(1);
        }
        throw new AssertionError("menu clock missing host word "+Integer.toHexString(expected)
            +", guest register "+Integer.toHexString(read(cores[1],SIOMULTI0,2)));
    }
    /** A reused round number must not admit a reply from the retired menu epoch. */
    private static void rejectOldRoundOnRetainedWire(DirectLinkOwner[] owners,long[] cores,
                                                       int[][] pixels,DirectLanWire host,DirectLanWire guest)
            throws Exception{
        Field f=DirectLanWire.class.getDeclaredField("incoming");
        f.setAccessible(true);
        BlockingQueue<?> hostQueue=(BlockingQueue<?>)f.get(host), guestQueue=(BlockingQueue<?>)f.get(guest);
        long end=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
        DirectLanWire.Event offer=null;
        while(offer==null&&System.nanoTime()<end){
            check(owners[0].render(cores[0],1,pixels[0],now())!=DirectLinkOwner.SOLO,
                    "host starts the first clock of the replacement epoch");
            Object head=guestQueue.peek();
            if(head instanceof DirectLanWire.Event&&((DirectLanWire.Event)head).kind==DirectLinkOwner.OFFER)
                offer=(DirectLanWire.Event)head;
            if(offer==null)Thread.sleep(1);
        }
        check(offer!=null&&offer.epoch==2&&offer.round==1&&offer.word==0x1358&&offer.baud==0,
                "replacement offer reuses round one on the same transport");
        long frozen=cycles(cores[0]);
        check(hostQueue.isEmpty()&&(read(cores[0],SIOCNT,2)&0x80)!=0
                &&(read(cores[0],IF,2)&IRQ)==0,"host is awaiting only the replacement-epoch native reply");
        check(guest.send(new DirectLanWire.Event(DirectLinkOwner.ANSWER,1,1,0x2468,0)),
                "inject the previous round's authentic-format reply on the peer wire");
        while(hostQueue.isEmpty()&&System.nanoTime()<end)Thread.sleep(1);
        check(hostQueue.size()==1,"retired-epoch answer arrived on the authenticated host wire");
        check(owners[0].render(cores[0],1,pixels[0],now())==DirectLinkOwner.PENDING
                &&hostQueue.isEmpty()&&guestQueue.peek()==offer&&cycles(cores[0])==frozen
                &&(read(cores[0],SIOCNT,2)&0x80)!=0&&(read(cores[0],IF,2)&IRQ)==0,
                "old reply must not release the new clock, produce an IRQ, or consume the guest offer");
    }
    private static void voluntaryMenuReentry(KeyManagerFactory keys,X509Certificate cert,
                                             ExecutorService workers,AtomicInteger approvals,
                                             String left,String right)throws Exception{
        int initialApprovals=approvals.get();
        long[] cores={open(left),open(right)};
        DirectLinkOwner[] owners={new DirectLinkOwner(),new DirectLinkOwner()};
        int[][] pixels={new int[LEN],new int[LEN]};
        try{
            check(cores[0]!=0&&cores[1]!=0,"open menu fixtures");
            int[] solo={frameSolo(cores[0],0,pixels[0]),frameSolo(cores[1],0,pixels[1])};
            DirectLanWire[] pair=pair(keys,cert,workers,approvals);
            try(DirectLanWire host=pair[0];DirectLanWire guest=pair[1]){
                SeenEpochs sent=new SeenEpochs(host,DirectLinkOwner.OFFER), answered=new SeenEpochs(guest,DirectLinkOwner.ANSWER);
                check(owners[0].start(cores[0],0,sent)&&owners[1].start(cores[1],1,answered),"admit menu cores");
                readyFrames(owners,cores,pixels,solo);
                expectActualTransfer(owners,cores,pixels,0x1357);
                check(sent.firstWords==1&&answered.firstWords==1,"first real transfer exactly once");
                long end=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                while(System.nanoTime()<end){
                    stepMenuPair(owners,cores,pixels,2);
                    if(sent.leftOldMode&&answered.readyAgain&&(read(cores[0],IF,2)&IRQ)==0)break;
                    Thread.sleep(1);
                }
                check(sent.leftOldMode&&answered.readyAgain&&!sent.readyAgain&&(read(cores[0],SIOCNT,2)&0x3000)==0
                        &&(read(cores[0],IF,2)&IRQ)==0,"voluntary menu exit enters new epoch without native serial completion");
                check(!host.isClosed()&&!guest.isClosed()&&approvals.get()==initialApprovals+1
                        &&stateSave(cores[0])==5,"the approved wire and native save lock still hold in the menu");
                readyFrames(owners,cores,pixels,solo); // Release B and return to MULTI.
                rejectOldRoundOnRetainedWire(owners,cores,pixels,host,guest);
                expectActualTransfer(owners,cores,pixels,0x1358);
                check(sent.readyAgain&&sent.secondWords==1&&answered.secondWords==1
                        &&!host.isClosed()&&!guest.isClosed()&&approvals.get()==initialApprovals+1,
                        "new epoch must carry its distinct word over the same once-approved TLS transport");
                owners[0].stopByUser();owners[1].stopByUser();
            }
            check(stateSave(cores[0])==0&&stateSave(cores[1])==0,"explicit unlink restores local save access");
            System.out.println("PASS real TLS+JNI voluntary menu exit/reentry: rejected old-epoch answer despite reused round; two exact transfers on one approved wire");
        }finally{
            for(int side=0;side<2;side++){
                owners[side].stop();if(cores[side]!=0)close(cores[side]);
            }
        }
    }
    private static void guestMenuReentry(KeyManagerFactory keys,X509Certificate cert,
                                          ExecutorService workers,AtomicInteger approvals,
                                          String left,String right)throws Exception{
        int initialApprovals=approvals.get();
        long[] cores={open(left),open(right)};
        DirectLinkOwner[] owners={new DirectLinkOwner(),new DirectLinkOwner()};
        int[][] pixels={new int[LEN],new int[LEN]};
        try{
            check(cores[0]!=0&&cores[1]!=0,"open authored guest menu fixtures");
            int[] solo={frameSolo(cores[0],0,pixels[0]),frameSolo(cores[1],0,pixels[1])};
            DirectLanWire[] pair=pair(keys,cert,workers,approvals);
            try(DirectLanWire host=pair[0];DirectLanWire guest=pair[1]){
                SeenEpochs sent=new SeenEpochs(host,DirectLinkOwner.OFFER), answered=new SeenEpochs(guest,DirectLinkOwner.ANSWER);
                check(owners[0].start(cores[0],0,sent)&&owners[1].start(cores[1],1,answered),"admit guest menu cores");
                readyFrames(owners,cores,pixels,solo);
                expectActualTransfer(owners,cores,pixels,0x1357);
                check(sent.firstWords==1&&answered.firstWords==1,"first real transfer exactly once");
                long end=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                while(System.nanoTime()<end){
                    check(owners[0].render(cores[0],2,pixels[0],now())!=DirectLinkOwner.SOLO,"host remains linked");
                    check(owners[1].render(cores[1],2,pixels[1],now())!=DirectLinkOwner.SOLO,"guest remains linked");
                    if(answered.leftOldMode&&sent.readyAgain&&(read(cores[1],IF,2)&IRQ)==0&&(read(cores[0],IF,2)&IRQ)==0)break;
                    Thread.sleep(1);
                }
                check(answered.leftOldMode&&sent.readyAgain&&!answered.readyAgain
                        &&(read(cores[0],SIOCNT,2)&0x3000)==0x2000&&(read(cores[1],SIOCNT,2)&0x3000)==0
                        &&(read(cores[1],IF,2)&IRQ)==0&&(read(cores[0],IF,2)&IRQ)==0,
                        "actual guest mode departure must preserve the host mode and retire the old IRQs");
                check(!host.isClosed()&&!guest.isClosed()&&approvals.get()==initialApprovals+1
                        &&stateSave(cores[0])==5&&stateSave(cores[1])==5,"same wire and both save locks through guest menu");
                // Keep the guest in its actual game's menu while the host is
                // actively trying to start a clock. Local rendering must not
                // stop, but the missing native peer cannot start serial work.
                final int hostWord=read(cores[0],SIOMULTI1,2);
                long firstCycles=cycles(cores[0]);
                int frames=0;
                end=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                while(frames<4&&System.nanoTime()<end){
                    int r=owners[0].render(cores[0],1,pixels[0],now());
                    check(r!=DirectLinkOwner.SOLO
                            &&owners[1].render(cores[1],2,pixels[1],now())!=DirectLinkOwner.SOLO,
                            "menu stay must not unlink an approved cable");
                    if(r>=0)frames++;
                    check((read(cores[0],SIOCNT,2)&0x88)==0
                            &&(read(cores[0],0x04000134,2)&2)==0
                            &&(read(cores[0],IF,2)&IRQ)==0&&read(cores[0],SIOMULTI1,2)==hostWord
                            &&sent.firstWords==1&&answered.firstWords==1
                            &&sent.secondWords==0&&answered.secondWords==0,
                            "while the guest stays in menu, holding A does not schedule or send a clock");
                }
                check(frames==4&&cycles(cores[0])>firstCycles
                        &&stateSave(cores[0])==5&&stateSave(cores[1])==5
                        &&!host.isClosed()&&!guest.isClosed(),
                        "host published real local frames while serial was gated and both save locks held");
                readyFrames(owners,cores,pixels,solo);
                // Guest is now in epoch two but no replacement native clock
                // exists. Send an authentic-format old round over the same
                // authorized stream, with a word distinguishable from either
                // real native offer. Inspect the real queue without draining it.
                int guestWord=read(cores[1],SIOMULTI0,2);
                check(guestWord!=0x7f19&&(read(cores[1],IF,2)&IRQ)==0&&sent.secondWords==0
                        &&answered.secondWords==0,"new epoch is idle before stale offer");
                check(host.send(new DirectLanWire.Event(DirectLinkOwner.OFFER,1,1,0x7f19,0)),
                        "send retired epoch offer on the retained TLS stream");
                BlockingQueue<?> queued=incoming(guest);
                end=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                boolean retiredOffered=false;
                while(System.nanoTime()<end&&!retiredOffered){
                    for(Object packet:queued.toArray()){
                        DirectLanWire.Event offer=(DirectLanWire.Event)packet;
                        if(offer.kind==DirectLinkOwner.OFFER&&offer.epoch==1&&offer.round==1&&offer.word==0x7f19)
                            retiredOffered=true;
                    }
                    if(!retiredOffered)Thread.sleep(1);
                }
                check(retiredOffered,"retired offer reached the authenticated guest untouched");
                check(owners[1].render(cores[1],0,pixels[1],now())!=DirectLinkOwner.SOLO&&queued.isEmpty()
                        &&!host.isClosed()&&!guest.isClosed(),"guest consumes and drops the old epoch without unlinking");
                check(read(cores[1],SIOMULTI0,2)==guestWord&&(read(cores[1],IF,2)&IRQ)==0
                        &&answered.firstWords==1&&answered.secondWords==0,
                        "no data, IRQ or reply may originate from the retired host offer");
                end=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                while(System.nanoTime()<end){
                    stepMenuPair(owners,cores,pixels,1);
                    if(finished(cores[0],SIOMULTI1,0x2469)&&finished(cores[1],SIOMULTI0,0x1357))break;
                    Thread.sleep(1);
                }
                check(finished(cores[0],SIOMULTI1,0x2469)&&finished(cores[1],SIOMULTI0,0x1357)
                        &&answered.readyAgain&&sent.secondWords==1&&answered.secondWords==1
                        &&!host.isClosed()&&!guest.isClosed()&&approvals.get()==initialApprovals+1,
                        "actual guest return emits one fresh answer and IRQ per core on same authorized wire");
                System.out.println("PASS TLS+JNI native host publishes four frames while guest stays in menu: "
                        +"no clock, packet or IRQ until the guest returns");
                owners[0].stopByUser();owners[1].stopByUser();
            }
            check(stateSave(cores[0])==0&&stateSave(cores[1])==0,"explicit unlink restores both local save operations");
            System.out.println("PASS real TLS+JNI native guest departure/reentry: retired OFFER ignored; new word/IRQs on retained approval");
        }finally{
            for(int side=0;side<2;side++){
                owners[side].stop();if(cores[side]!=0)close(cores[side]);
            }
        }
    }
    /** Two games can reach their menus before either sees the peer's departure. */
    private static void simultaneousMenuReentry(KeyManagerFactory keys,X509Certificate cert,
                                                  ExecutorService workers,AtomicInteger approvals,
                                                  String left,String right)throws Exception{
        int initial=approvals.get();
        long[] cores={open(left),open(right)};
        DirectLinkOwner[] owners={new DirectLinkOwner(),new DirectLinkOwner()};
        int[][] pixels={new int[LEN],new int[LEN]};
        try{
            check(cores[0]!=0&&cores[1]!=0,"open dual menu fixtures");
            int[] solo={frameSolo(cores[0],0,pixels[0]),frameSolo(cores[1],0,pixels[1])};
            DirectLanWire[] base=pair(keys,cert,workers,approvals);
            try(DirectLanWire host=base[0];DirectLanWire guest=base[1]){
                SeenEpochs[] scope={new SeenEpochs(host,DirectLinkOwner.OFFER),
                        new SeenEpochs(guest,DirectLinkOwner.ANSWER)};
                check(owners[0].start(cores[0],0,scope[0])&&owners[1].start(cores[1],1,scope[1]),
                        "admit both native menu cores");
                readyFrames(owners,cores,pixels,solo);
                expectActualTransfer(owners,cores,pixels,0x1357);
                for(SeenEpochs side:scope)side.holdInbound=true;
                long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                while(System.nanoTime()<until){
                    for(int side=0;side<2;side++)
                        check(owners[side].render(cores[side],2,pixels[side],now())!=DirectLinkOwner.SOLO,
                                "independent local departure must retain the approved cable");
                    if(scope[0].leftOldMode&&scope[1].leftOldMode
                            &&(read(cores[0],IF,2)&IRQ)==0&&(read(cores[1],IF,2)&IRQ)==0)break;
                    Thread.sleep(1);
                }
                for(int side=0;side<2;side++)check(scope[side].leftOldMode&&!scope[side].readyAgain
                        &&scope[side].firstWords==1&&scope[side].secondWords==0
                        &&(read(cores[side],SIOCNT,2)&0x3000)==0&&(read(cores[side],IF,2)&IRQ)==0
                        &&stateSave(cores[side])==5,"each game left MULTI independently, acknowledged IRQ, retained save lock");
                for(DirectLanWire wire:base){
                    BlockingQueue<?> queue=incoming(wire);
                    until=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                    while(queue.size()<2&&System.nanoTime()<until)Thread.sleep(1);
                    Object[] modes=queue.toArray();
                    check(modes.length==2,"exactly two queued departure mode announcements");
                    for(int at=0;at<2;at++){
                        DirectLanWire.Event event=(DirectLanWire.Event)modes[at];
                        check(event.kind==DirectLinkOwner.MODE&&event.epoch==at+1&&event.word==0,
                                "each endpoint really sent old and new menu modes over TLS");
                    }
                }
                for(SeenEpochs side:scope)side.holdInbound=false;
                readyFrames(owners,cores,pixels,solo);
                until=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                while(System.nanoTime()<until){
                    stepMenuPair(owners,cores,pixels,1);
                    if(finished(cores[0],SIOMULTI1,0x2469)&&finished(cores[1],SIOMULTI0,0x1358))break;
                    Thread.sleep(1);
                }
                check(finished(cores[0],SIOMULTI1,0x2469)&&finished(cores[1],SIOMULTI0,0x1358)
                        &&approvals.get()==initial+1&&!host.isClosed()&&!guest.isClosed(),
                        "crossed departures converge on the same still-approved wire and exchange distinct native words");
                for(int side=0;side<2;side++){
                    check(scope[side].readyAgain&&scope[side].secondWords==1&&stateSave(cores[side])==5,
                            "both games get exactly one new clock in epoch two");
                    owners[side].stopByUser();
                }
            }
            check(stateSave(cores[0])==0&&stateSave(cores[1])==0,"normal unlink restores both saves");
            System.out.println("PASS TLS+JNI crossed native menu departures converge to one fresh clock on the same approved wire");
        }finally{
            for(int side=0;side<2;side++){
                owners[side].stop();if(cores[side]!=0)close(cores[side]);
            }
        }
    }

    /** Product Classic stream/adapter over a desktop byte carrier, not Android Bluetooth. */
    private static ClassicAsyncChannel[] classicPair(KeyManagerFactory keys,X509Certificate cert,
                                                       ExecutorService workers,AtomicInteger approvals)throws Exception{
        return classicPair(keys,cert,workers,approvals,null);
    }
    private static ClassicAsyncChannel[] classicPair(KeyManagerFactory keys,X509Certificate cert,
                                                       ExecutorService workers,AtomicInteger approvals,
                                                       Socket[] testCarrier)throws Exception{
        SSLContext hostContext=SSLContext.getInstance("TLS"),guestContext=SSLContext.getInstance("TLS");
        hostContext.init(keys.getKeyManagers(),null,null);
        KeyStore trust=KeyStore.getInstance(KeyStore.getDefaultType());trust.load(null,null);
        trust.setCertificateEntry("exact test peer",cert);
        TrustManagerFactory trusts=TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
        trusts.init(trust);guestContext.init(null,trusts.getTrustManagers(),null);
        byte[] token=new byte[24];new SecureRandom().nextBytes(token);
        InetAddress loop=InetAddress.getByAddress(new byte[]{127,0,0,1});
        try(ServerSocket listener=new ServerSocket(0,1,loop)){
            Socket guest=new Socket(loop,listener.getLocalPort()),host=null;
            Future<ClassicAsyncChannel> admitted=null;
            boolean handedOff=false;
            try{
                host=listener.accept();
                host.setSoTimeout(3000);guest.setSoTimeout(3000);
                final Socket hostSocket=host;
                admitted=workers.submit(()->{
                    SSLEngine engine=hostContext.createSSLEngine();engine.setUseClientMode(false);
                    ClassicTlsStream stream=new ClassicTlsStream(engine,hostSocket.getInputStream(),hostSocket.getOutputStream(),hostSocket);
                    stream.handshake();stream.host(token,()->{approvals.incrementAndGet();return true;});
                    hostSocket.setSoTimeout(0);
                    return new ClassicAsyncChannel(stream);
                });
                SSLEngine engine=guestContext.createSSLEngine();engine.setUseClientMode(true);
                ClassicTlsStream stream=new ClassicTlsStream(engine,guest.getInputStream(),guest.getOutputStream(),guest);
                stream.handshake();stream.guest(token,()->true);
                guest.setSoTimeout(0);
                ClassicAsyncChannel hostWire=admitted.get(5,TimeUnit.SECONDS),guestWire=new ClassicAsyncChannel(stream);
                if(testCarrier!=null){testCarrier[0]=host;testCarrier[1]=guest;}
                handedOff=true;
                return new ClassicAsyncChannel[]{hostWire,guestWire};
            }finally{
                java.util.Arrays.fill(token,(byte)0);
                if(!handedOff){
                    if(admitted!=null)admitted.cancel(true);
                    try{guest.close();}finally{if(host!=null)host.close();}
                }
            }
        }
    }
    private static void voluntaryLanToClassic(KeyManagerFactory keys,X509Certificate cert,
                                               ExecutorService workers,AtomicInteger approvals,
                                               String left,String right)throws Exception{
        int before=approvals.get();
        long[] cores={open(left),open(right)};
        DirectLinkOwner[] owners={new DirectLinkOwner(),new DirectLinkOwner()};
        int[][] pixels={new int[LEN],new int[LEN]};
        try{
            check(cores[0]!=0&&cores[1]!=0,"open transport-switch fixtures");
            int[] solo={frameSolo(cores[0],0,pixels[0]),frameSolo(cores[1],0,pixels[1])};
            DirectLanWire[] old=pair(keys,cert,workers,approvals);
            try(DirectLanWire oldHost=old[0];DirectLanWire oldGuest=old[1]){
                start(owners,cores,old);
                readyFrames(owners,cores,pixels,solo);
                expectActualTransfer(owners,cores,pixels,0x1357);
                for(int side=0;side<2;side++){
                    owners[side].stopByUser();
                    check(owners[side].status().startsWith("Saliste de Link")&&stateSave(cores[side])==0,
                            "voluntary Wi-Fi stop must restore native local save access");
                }
                // Reenter the authored cable menu as a solo player. The new
                // local clock has a distinct outbound word and no old host IRQ.
                for(int i=0;i<3;i++)check(frameSolo(cores[0],2,pixels[0])>=0,"leave the menu in solo");
                check((read(cores[0],SIOCNT,2)&0x3000)==0&&(read(cores[0],IF,2)&IRQ)==0,
                        "clear the old clock before switching transport");
                solo[0]=frameSolo(cores[0],0,pixels[0]);solo[1]=frameSolo(cores[1],0,pixels[1]);
                ClassicAsyncChannel[] next=classicPair(keys,cert,workers,approvals);
                try(AutoCloseable classicHost=next[0]::close;AutoCloseable classicGuest=next[1]::close){
                    for(int side=0;side<2;side++)
                        check(owners[side].start(cores[side],side,next[side])&&stateSave(cores[side])==5,
                                "fresh Classic stream claims the same native core independently");
                    oldHost.close();oldGuest.close();
                    readyFrames(owners,cores,pixels,solo);
                    expectActualTransfer(owners,cores,pixels,0x1358);
                    check(approvals.get()==before+2&&!next[0].isClosed()&&!next[1].isClosed(),
                            "Classic exchange needs its own consent and is independent of retired Wi-Fi");
                    owners[0].stopByUser();owners[1].stopByUser();
                }
            }
            check(stateSave(cores[0])==0&&stateSave(cores[1])==0,"local saves return after voluntary Classic unlink");
            System.out.println("PASS real TLS+JNI voluntary Wi-Fi to Classic adapter switch: independent approvals, exact native words, saves restored");
        }finally{
            for(int side=0;side<2;side++){
                owners[side].stop();if(cores[side]!=0)close(cores[side]);
            }
        }
    }
    /** TCP FIN stands in for a carrier that loses its send half while both games are idle-ready. */
    private static void classicReadyHalfClose(KeyManagerFactory keys,X509Certificate cert,
                                              ExecutorService workers,AtomicInteger approvals,
                                              String left,String right)throws Exception{
        int beforeApprovals=approvals.get();
        long[] cores={open(left),open(right)};
        DirectLinkOwner[] owners={new DirectLinkOwner(),new DirectLinkOwner()};
        int[][] pixels={new int[LEN],new int[LEN]};
        try{
            check(cores[0]!=0&&cores[1]!=0,"open ready-phase Classic fixtures");
            int[] solo={frameSolo(cores[0],0,pixels[0]),frameSolo(cores[1],0,pixels[1])};
            Socket[] carrier=new Socket[2];
            ClassicAsyncChannel[] old=classicPair(keys,cert,workers,approvals,carrier);
            try(AutoCloseable closeHost=old[0]::close;AutoCloseable closeGuest=old[1]::close){
                for(int side=0;side<2;side++)check(owners[side].start(cores[side],side,old[side]),
                    "Classic native admission before ready outage");
                readyFrames(owners,cores,pixels,solo);
                expectMultiplayerReadyPins(cores,true);
                final long[] cyclesBefore={cycles(cores[0]),cycles(cores[1])};
                final int[] receive0={read(cores[0],SIOMULTI0,2),read(cores[1],SIOMULTI0,2)};
                final int[] receive1={read(cores[0],SIOMULTI1,2),read(cores[1],SIOMULTI1,2)};
                for(int side=0;side<2;side++)check(old[side].poll()==null
                    &&(read(cores[side],SIOCNT,2)&0x80)==0&&(read(cores[side],IF,2)&IRQ)==0,
                    "no clock, reply or IRQ before the one-sided FIN");
                // Keep the origin read half open. Its adapter will only see
                // closure once the peer reader observes FIN and retires its carrier.
                carrier[0].shutdownOutput();
                long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                while((!old[0].isClosed()||!old[1].isClosed())&&System.nanoTime()<deadline)Thread.sleep(1);
                check(old[0].isClosed()&&old[1].isClosed(),"FIN must retire both authenticated Classic adapters");
                for(int side=0;side<2;side++){
                    check(owners[side].render(cores[side],1,pixels[side],now())==DirectLinkOwner.SOLO
                        &&owners[side].status().startsWith("Se perdió la conexión")&&!owners[side].running(),
                        "idle-ready cable must report loss before a new A press reaches the game");
                    check(cycles(cores[side])==cyclesBefore[side]
                        &&(read(cores[side],SIOCNT,2)&0x80)==0&&(read(cores[side],IF,2)&IRQ)==0
                        &&read(cores[side],SIOMULTI0,2)==receive0[side]
                        &&read(cores[side],SIOMULTI1,2)==receive1[side]
                        &&stateSave(cores[side])==0&&stateLoad(cores[side])==0,
                        "ready outage preserves native words/IRQ/cycles and unlocks saves");
                    solo[side]=frameSolo(cores[side],0,pixels[side]);
                    check(solo[side]>=0,"solo can render after an idle-ready Classic outage");
                }
                expectMultiplayerReadyPins(cores,false);
                ClassicAsyncChannel[] fresh=classicPair(keys,cert,workers,approvals);
                try(AutoCloseable closeFreshHost=fresh[0]::close;AutoCloseable closeFreshGuest=fresh[1]::close){
                    for(int side=0;side<2;side++)check(owners[side].start(cores[side],side,fresh[side]),
                        "fresh Classic consent reacquires the same native cores");
                    old[0].close();old[1].close();
                    readyFrames(owners,cores,pixels,solo);
                    expectMultiplayerReadyPins(cores,true);
                    expectActualTransfer(owners,cores,pixels,0x1357);
                    check(approvals.get()==beforeApprovals+2&&!fresh[0].isClosed()&&!fresh[1].isClosed(),
                        "retired FIN cannot close the separately approved replacement Classic cable");
                    owners[0].stopByUser();owners[1].stopByUser();
                }
            }
            System.out.println("PASS exact Classic ready-phase carrier FIN: both retire before a new clock, fresh Classic exchanges native words");
        }finally{
            for(int side=0;side<2;side++){
                owners[side].stop();if(cores[side]!=0)close(cores[side]);
            }
        }
    }
    private static void classicCutThenFreshLan(KeyManagerFactory keys,X509Certificate cert,
                                               ExecutorService workers,AtomicInteger approvals,
                                               String left,String right)throws Exception{
        int beforeApprovals=approvals.get();
        long[] cores={open(left),open(right)};
        DirectLinkOwner[] owners={new DirectLinkOwner(),new DirectLinkOwner()};
        int[][] pixels={new int[LEN],new int[LEN]};
        try{
            check(cores[0]!=0&&cores[1]!=0,"open Classic cut fixtures");
            int[] solo={frameSolo(cores[0],0,pixels[0]),frameSolo(cores[1],0,pixels[1])};
            Socket[] carrier=new Socket[2];
            ClassicAsyncChannel[] old=classicPair(keys,cert,workers,approvals,carrier);
            try(AutoCloseable oldHost=old[0]::close;AutoCloseable oldGuest=old[1]::close){
                for(int side=0;side<2;side++)
                    check(owners[side].start(cores[side],side,old[side])&&stateSave(cores[side])==5,
                            "Classic transport must hold a native lease on both cores");
                readyFrames(owners,cores,pixels,solo);
                long end=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                DirectLinkOwner.Packet offer=null;
                while(System.nanoTime()<end){
                    check(owners[0].render(cores[0],1,pixels[0],now())!=DirectLinkOwner.SOLO,
                        "host must park at a native clock before the carrier cut");
                    DirectLinkOwner.Packet p=old[1].poll();
                    if(p!=null&&p.kind==DirectLinkOwner.OFFER){offer=p;break;}
                    Thread.sleep(1);
                }
                check(offer!=null&&offer.epoch==1&&offer.round==1&&offer.word==0x1357
                    &&(read(cores[0],SIOCNT,2)&0x80)!=0,"actual Classic TLS offer is waiting for the paused guest");
                long parked=cycles(cores[0]);
                int prior=read(cores[0],SIOMULTI1,2);
                check((read(cores[0],IF,2)&IRQ)==0&&(read(cores[1],IF,2)&IRQ)==0,
                    "neither core completed the pending transfer");
                // Break the underlying TCP carrier without a voluntary owner
                // stop or a fabricated incoming session/transport event.
                carrier[1].close();
                end=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                while((!old[0].isClosed()||!old[1].isClosed())&&System.nanoTime()<end)Thread.sleep(1);
                check(old[0].isClosed()&&old[1].isClosed(),"both Classic workers observed real carrier closure");
                for(int side=0;side<2;side++)
                    check(owners[side].render(cores[side],0,pixels[side],now())==DirectLinkOwner.SOLO
                        &&owners[side].status().startsWith("Se perdió la conexión"),
                        "retire exactly the disconnected Classic lease");
                check(cycles(cores[0])==parked && (read(cores[0],SIOCNT,2)&0x80)==0
                    && (read(cores[0],IF,2)&IRQ)==0 && read(cores[0],SIOMULTI1,2)==prior,
                    "Classic loss must not advance the paused core, fabricate an IRQ or apply a response");
                for(int side=0;side<2;side++){
                    solo[side]=frameSolo(cores[side],0,pixels[side]);
                    check(solo[side]>=0&&stateSave(cores[side])==0&&stateLoad(cores[side])==0,
                        "local frames and saves resume after abrupt Classic loss");
                }
                DirectLanWire[] fresh=pair(keys,cert,workers,approvals);
                try(DirectLanWire freshHost=fresh[0];DirectLanWire freshGuest=fresh[1]){
                    start(owners,cores,fresh);
                    old[0].close();old[1].close();
                    readyFrames(owners,cores,pixels,solo);
                    expectActualTransfer(owners,cores,pixels,0x1357);
                    check(approvals.get()==beforeApprovals+2&&!freshHost.isClosed()&&!freshGuest.isClosed(),
                        "replacement Wi-Fi needs independent approval and completes a real transfer");
                    owners[0].stopByUser();owners[1].stopByUser();
                }
            }
            check(stateSave(cores[0])==0&&stateSave(cores[1])==0,"replacement retirement restores save access");
            System.out.println("PASS exact Classic carrier cut while parked: no stale IRQ, cycles or word; fresh approved LAN transfer succeeds");
        }finally{
            for(int side=0;side<2;side++){
                owners[side].stop();if(cores[side]!=0)close(cores[side]);
            }
        }
    }
    /** Use the supplied owner clock, not a wall-clock sleep, to hit the exact deadline. */
    private static void silentPeerDeadline(KeyManagerFactory keys,X509Certificate cert,
                                            ExecutorService workers,AtomicInteger approvals,
                                            String left,String right,boolean wrongRound)throws Exception{
        int initial=approvals.get();
        long[] cores={open(left),open(right)};
        DirectLinkOwner[] owners={new DirectLinkOwner(),new DirectLinkOwner()};
        int[][] pixels={new int[LEN],new int[LEN]};
        final long offeredAt=10000;
        try{
            check(cores[0]!=0&&cores[1]!=0,"open deadline fixtures");
            int[] solo={frameSolo(cores[0],0,pixels[0]),frameSolo(cores[1],0,pixels[1])};
            DirectLanWire[] old=pair(keys,cert,workers,approvals);
            try(DirectLanWire host=old[0];DirectLanWire guest=old[1]){
                start(owners,cores,old);
                readyFrames(owners,cores,pixels,solo);
                long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                DirectLanWire.Event offer=null;
                while(offer==null&&System.nanoTime()<until){
                    check(owners[0].render(cores[0],1,pixels[0],offeredAt)!=DirectLinkOwner.SOLO,
                            "host must produce the pending clock");
                    DirectLanWire.Event packet=guest.poll();
                    if(packet!=null&&packet.kind==DirectLinkOwner.OFFER)offer=packet;
                    if(offer==null)Thread.sleep(1);
                }
                check(offer!=null&&offer.epoch==1&&offer.round==1&&offer.word==0x1357&&offer.baud==0,
                        "paused TLS peer received the exact offer but did not feed it to its core");
                long frozen=cycles(cores[0]);
                check(!host.isClosed()&&!guest.isClosed()&&(read(cores[0],SIOCNT,2)&0x80)!=0,
                        "the transport and native pending clock remain live before the deadline");
                if(wrongRound){
                    Field incoming=DirectLanWire.class.getDeclaredField("incoming");
                    incoming.setAccessible(true);
                    BlockingQueue<?> queue=(BlockingQueue<?>)incoming.get(host);
                    check(queue.isEmpty(),"no unread real answers");
                    check(guest.send(new DirectLanWire.Event(DirectLinkOwner.ANSWER,1,2,0x2468,0)),
                            "send the wrong-round answer over authenticated TLS");
                    until=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                    while(queue.isEmpty()&&System.nanoTime()<until)Thread.sleep(1);
                    check(queue.size()==1,"wrong-round answer delivered before timeout");
                }
                check(owners[0].render(cores[0],1,pixels[0],offeredAt+1499)==DirectLinkOwner.PENDING
                        &&cycles(cores[0])==frozen&&stateSave(cores[0])==5,
                        "at 1499 ms the native CPU and save lock must still be parked");
                if(wrongRound){
                    Field incoming=DirectLanWire.class.getDeclaredField("incoming");
                    incoming.setAccessible(true);
                    check(((BlockingQueue<?>)incoming.get(host)).isEmpty(),"wrong round was consumed, not left queued");
                }
                check(owners[0].render(cores[0],1,pixels[0],offeredAt+1500)==DirectLinkOwner.SOLO
                        &&owners[0].status().startsWith("El cable no respondió"),
                        "the exact 1500 ms deadline must report a silent cable, not peer EOF");
                check(cycles(cores[0])==frozen&&(read(cores[0],SIOCNT,2)&0x80)==0
                        &&(read(cores[0],IF,2)&IRQ)==0&&read(cores[0],SIOMULTI1,2)!=0x2468
                        &&stateSave(cores[0])==0,"timeout must not fabricate cycles, an IRQ or a guest word");
                until=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                while(!guest.isClosed()&&System.nanoTime()<until)Thread.sleep(1);
                check(guest.isClosed()&&owners[1].render(cores[1],0,pixels[1],now())==DirectLinkOwner.SOLO
                        &&stateSave(cores[1])==0,"peer sees actual closure and releases its save lock");
            }
            for(int side=0;side<2;side++)solo[side]=frameSolo(cores[side],0,pixels[side]);
            DirectLanWire[] fresh=pair(keys,cert,workers,approvals);
            try(DirectLanWire host=fresh[0];DirectLanWire guest=fresh[1]){
                start(owners,cores,fresh);
                readyFrames(owners,cores,pixels,solo);
                expectActualTransfer(owners,cores,pixels,0x1357);
                check(approvals.get()==initial+2&&!host.isClosed()&&!guest.isClosed(),
                        "a fresh transfer needed independent consent and stayed connected");
            }
            System.out.println(wrongRound ? "PASS exact TLS+JNI wrong-round answer does not advance or extend the native clock"
                    : "PASS exact TLS+JNI silent peer deadline: parked through 1499 ms, canceled at 1500 ms, fresh transfer succeeds");
        }finally{
            for(int side=0;side<2;side++){
                owners[side].stop();if(cores[side]!=0)close(cores[side]);
            }
        }
    }
    /** Distinguish an authenticated answer already queued at the deadline from a silent cable. */
    private static void queuedAnswerAtDeadline(KeyManagerFactory keys,X509Certificate cert,
                                                ExecutorService workers,AtomicInteger approvals,
                                                String left,String right,boolean mismatchedBaud)throws Exception{
        int initial=approvals.get();
        long[] cores={open(left),open(right)};
        DirectLinkOwner[] owners={new DirectLinkOwner(),new DirectLinkOwner()};
        int[][] pixels={new int[LEN],new int[LEN]};
        final long offeredAt=10000;
        Field incoming=DirectLanWire.class.getDeclaredField("incoming");
        incoming.setAccessible(true);
        try{
            check(cores[0]!=0&&cores[1]!=0,"open queued-answer fixtures");
            int[] solo={frameSolo(cores[0],0,pixels[0]),frameSolo(cores[1],0,pixels[1])};
            DirectLanWire[] first=pair(keys,cert,workers,approvals);
            try(DirectLanWire host=first[0];DirectLanWire guest=first[1]){
                start(owners,cores,first);
                readyFrames(owners,cores,pixels,solo);
                BlockingQueue<?> pending=(BlockingQueue<?>)incoming.get(host);
                check(pending.isEmpty(),"host starts with no unprocessed ready notification");
                long end=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                while((read(cores[0],SIOCNT,2)&0x80)==0&&System.nanoTime()<end){
                    check(owners[0].render(cores[0],1,pixels[0],offeredAt)!=DirectLinkOwner.SOLO,
                            "host opens pending clock");
                    Thread.sleep(1);
                }
                check((read(cores[0],SIOCNT,2)&0x80)!=0&&(read(cores[0],IF,2)&IRQ)==0,
                        "host reached pending clock before the answer");
                long frozen=cycles(cores[0]);
                check(owners[0].render(cores[0],1,pixels[0],offeredAt+1499)==DirectLinkOwner.PENDING
                        &&cycles(cores[0])==frozen,"host is parked just before deadline");
                if(mismatchedBaud){
                    // Same epoch and round, but the receiver must match the speed
                    // of the parked clock as well as its sequence. Only the actual
                    // guest's later answer may release this clock.
                    check(guest.send(new DirectLanWire.Event(DirectLinkOwner.ANSWER,1,1,0x2468,1)),
                            "queue a same-round answer at a different speed");
                    while(pending.isEmpty()&&System.nanoTime()<end)Thread.sleep(1);
                    check(pending.size()==1,"mismatched speed reached the authenticated receiver");
                    check(owners[0].render(cores[0],1,pixels[0],offeredAt+1499)==DirectLinkOwner.PENDING
                            &&pending.isEmpty()&&cycles(cores[0])==frozen&&stateSave(cores[0])==5
                            &&(read(cores[0],SIOCNT,2)&0x80)!=0&&(read(cores[0],IF,2)&IRQ)==0
                            &&read(cores[0],SIOMULTI1,2)!=0x2468,
                            "different speed cannot complete the clock, advance cycles, deliver word/IRQ or release the save lock");
                }
                // Fill the first 15 slots of the actual authenticated transport
                // with harmless current-epoch ready notices, then let the guest
                // native core produce the final slot's real serial response.
                for(int n=0;n<15;n++){
                    check(guest.send(new DirectLanWire.Event(DirectLinkOwner.MODE,1,0,1,0)),
                            "queue ready notification "+n);
                    while(pending.size()<n+1&&System.nanoTime()<end)Thread.sleep(1);
                    check(pending.size()==n+1,"ordered ready notification reached host");
                }
                while(pending.size()<16&&System.nanoTime()<end){
                    check(owners[1].render(cores[1],0,pixels[1],now())!=DirectLinkOwner.SOLO,
                            "guest still running at answer");
                    Thread.sleep(1);
                }
                Object[] batch=pending.toArray();
                check(batch.length==16,"exactly one full inbound batch");
                for(int n=0;n<15;n++)check(((DirectLanWire.Event)batch[n]).kind==DirectLinkOwner.MODE,
                        "FIFO preserved mode before answer");
                DirectLanWire.Event answer=(DirectLanWire.Event)batch[15];
                check(answer.kind==DirectLinkOwner.ANSWER&&answer.epoch==1&&answer.round==1
                        &&answer.word==0x2468&&answer.baud==0,"last item is the exact native response");
                check(owners[0].render(cores[0],1,pixels[0],offeredAt+1500)!=DirectLinkOwner.SOLO,
                        "a queued answer must be considered before timeout");
                end=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                while((!finished(cores[0],SIOMULTI1,0x2468)||!finished(cores[1],SIOMULTI0,0x1357))
                        &&System.nanoTime()<end){
                    check(owners[0].render(cores[0],0,pixels[0],offeredAt+1500)!=DirectLinkOwner.SOLO,
                            "host still running after deadline");
                    check(owners[1].render(cores[1],0,pixels[1],now())!=DirectLinkOwner.SOLO,
                            "guest still running after deadline");
                }
                check(finished(cores[0],SIOMULTI1,0x2468)&&finished(cores[1],SIOMULTI0,0x1357)
                        &&approvals.get()==initial+1&&!host.isClosed()&&!guest.isClosed()
                        &&stateSave(cores[0])==5,"actual words and IRQs complete on the existing approved wire");
            }
            System.out.println(mismatchedBaud
                    ? "PASS TLS+JNI the wrong speed cannot release a parked clock; the exact same-round native answer still completes at the deadline"
                    : "PASS TLS+JNI deadline with full RX batch: slot 16 answer completes actual clock instead of timing out");
        }finally{
            for(int side=0;side<2;side++){
                owners[side].stop();if(cores[side]!=0)close(cores[side]);
            }
        }
    }
    /** A delayed, separately approved contender must not replace a live parked clock. */
    private static void refuseSecondWireWhileClockParked(KeyManagerFactory keys,X509Certificate cert,
                                                        ExecutorService workers,AtomicInteger approvals,
                                                        String left,String right)throws Exception{
        final int initial=approvals.get();
        long[] cores={open(left),open(right)};
        DirectLinkOwner[] owners={new DirectLinkOwner(),new DirectLinkOwner()};
        int[][] pixels={new int[LEN],new int[LEN]};
        Field field=DirectLanWire.class.getDeclaredField("incoming");
        field.setAccessible(true);
        try{
            check(cores[0]!=0&&cores[1]!=0,"open contender fixtures");
            int[] solo={frameSolo(cores[0],0,pixels[0]),frameSolo(cores[1],0,pixels[1])};
            DirectLanWire[] retained=pair(keys,cert,workers,approvals);
            try(DirectLanWire host=retained[0];DirectLanWire guest=retained[1]){
                DirectLanChannel[] channels={new DirectLanChannel(host),new DirectLanChannel(guest)};
                for(int side=0;side<2;side++)
                    check(owners[side].start(cores[side],side,channels[side]),"admit retained wire");
                readyFrames(owners,cores,pixels,solo);
                BlockingQueue<?> queue=(BlockingQueue<?>)field.get(guest);
                long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                long offeredAt=now();
                while(queue.isEmpty()&&System.nanoTime()<until){
                    check(owners[0].render(cores[0],1,pixels[0],offeredAt)!=DirectLinkOwner.SOLO,
                            "live wire must produce a clock");
                    Thread.sleep(1);
                }
                Object first=queue.peek();
                check(first instanceof DirectLanWire.Event,"actual offer is queued");
                DirectLanWire.Event offer=(DirectLanWire.Event)first;
                check(offer.kind==DirectLinkOwner.OFFER&&offer.epoch==1&&offer.round==1
                        &&offer.word==0x1357&&offer.baud==0,"exact retained clock");
                long[] cyclesBefore={cycles(cores[0]),cycles(cores[1])};
                int[] registers={SIOCNT,SIOMULTI0,SIOMULTI1,IF};
                int[][] previous=new int[2][registers.length];
                for(int side=0;side<2;side++)
                    for(int i=0;i<registers.length;i++)previous[side][i]=read(cores[side],registers[i],2);
                check((previous[0][0]&0x80)!=0&&(previous[0][3]&IRQ)==0,"host is parked before any reply");

                AtomicInteger admitted=new AtomicInteger();
                for(int side=0;side<2;side++){
                    // A repeated delivery of the original already admitted
                    // endpoint must not be treated as a disposable contender.
                    check(!owners[side].start(cores[side],side,channels[side],admitted::incrementAndGet)
                                    &&!channels[side].isClosed()&&owners[side].running()
                                    &&cycles(cores[side])==cyclesBefore[side]
                                    &&stateSave(cores[side])==5&&stateLoad(cores[side])==5,
                            "retry on the identical endpoint is rejected without closing the live wire");
                    for(int i=0;i<registers.length;i++)check(read(cores[side],registers[i],2)==previous[side][i],
                            "duplicate delivery must not modify an active clock's registers or IRQ");
                }
                check(admitted.get()==0&&queue.peek()==offer&&approvals.get()==initial+1,
                        "duplicate delivery keeps the original queued offer and does not readmit");
                for(int side=0;side<2;side++){
                    // Independently authenticate each contender. Closing the
                    // rejected host's wire must not turn the guest's test into
                    // the trivial already-closed-transport path.
                    DirectLanWire[] contender=pair(keys,cert,workers,approvals);
                    try(DirectLanWire otherHost=contender[0];DirectLanWire otherGuest=contender[1]){
                        check(approvals.get()==initial+2+side&&!otherHost.isClosed()&&!otherGuest.isClosed(),
                                "contending sockets were actually authenticated and approved");
                        check(!owners[side].start(cores[side],side,new DirectLanChannel(contender[side]),admitted::incrementAndGet)
                                        &&contender[side].isClosed(),
                                "busy owner must refuse and close only its contender");
                        check(owners[side].running()&&cycles(cores[side])==cyclesBefore[side]
                                        &&stateSave(cores[side])==5&&stateLoad(cores[side])==5,
                                "refusal must not advance native cycles or release save/state ownership");
                        for(int i=0;i<registers.length;i++)check(read(cores[side],registers[i],2)==previous[side][i],
                                "refusal must not change either core's serial state or IRQ");
                    }
                }
                check(admitted.get()==0&&!host.isClosed()&&!guest.isClosed()&&queue.peek()==offer,
                        "no contender callback and original authenticated offer is still present");
                check(owners[0].render(cores[0],1,pixels[0],offeredAt)==DirectLinkOwner.PENDING
                                &&cycles(cores[0])==cyclesBefore[0],
                        "after denial the host is still parked at the same clock");
                // Keep the owner clock before expiry while the independent TLS
                // handshake completes; the native CPU and actual TCP still run.
                until=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                while(System.nanoTime()<until&&!finished(cores[0],SIOMULTI1,0x2468)){
                    check(owners[1].render(cores[1],0,pixels[1],offeredAt)!=DirectLinkOwner.SOLO
                                    &&owners[0].render(cores[0],0,pixels[0],offeredAt)!=DirectLinkOwner.SOLO,
                            "original approved wire still carries the exchange");
                    Thread.sleep(1);
                }
                check(finished(cores[0],SIOMULTI1,0x2468)&&finished(cores[1],SIOMULTI0,0x1357)
                                &&!host.isClosed()&&!guest.isClosed(),
                        "only the retained approved wire completed the real words and IRQs");
                for(int side=0;side<2;side++){
                    owners[side].stopByUser();
                    check(stateSave(cores[side])==0&&stateLoad(cores[side])==0,"voluntary unlink restores saves");
                }
            }
            System.out.println("PASS TLS+JNI duplicate delivery of the admitted endpoint neither closes nor readmits it; original native clock completes");
            System.out.println("PASS TLS+JNI busy admission: a second approved wire cannot replace a parked native clock");
        }finally{
            for(int side=0;side<2;side++){
                owners[side].stop();if(cores[side]!=0)close(cores[side]);
            }
        }
    }

    private static void localUnlinkWithQueuedAnswer(KeyManagerFactory keys,X509Certificate cert,
                                                        ExecutorService workers,AtomicInteger approvals,
                                                        String left,String right)throws Exception{
        int initial=approvals.get();
        long[] cores={open(left),open(right)};
        DirectLinkOwner[] owners={new DirectLinkOwner(),new DirectLinkOwner()};
        int[][] pixels={new int[LEN],new int[LEN]};
        try{
            check(cores[0]!=0&&cores[1]!=0,"open local unlink fixtures");
            int[] solo={frameSolo(cores[0],0,pixels[0]),frameSolo(cores[1],0,pixels[1])};
            DirectLanWire[] first=pair(keys,cert,workers,approvals);
            try(DirectLanWire host=first[0];DirectLanWire guest=first[1]){
                start(owners,cores,first);
                readyFrames(owners,cores,pixels,solo);
                guestCommitsBeforeHost(owners,cores,pixels,host);
                Field incoming=DirectLanWire.class.getDeclaredField("incoming");
                incoming.setAccessible(true);
                Object queued=((BlockingQueue<?>)incoming.get(host)).peek();
                check(queued instanceof DirectLanWire.Event,"native answer reached host queue before local unlink");
                DirectLanWire.Event answer=(DirectLanWire.Event)queued;
                check(answer.kind==DirectLinkOwner.ANSWER&&answer.epoch==1&&answer.round==1&&answer.word==0x2468,
                        "native answer is waiting for owner admission");
                long frozen=cycles(cores[0]);
                check(stateSave(cores[0])==5&&(read(cores[0],SIOCNT,2)&0x80)!=0,
                        "host is parked and save locked before unlink");
                owners[0].stopByUser();
                check(owners[0].status().startsWith("Saliste de Link")&&owners[0].render(cores[0],0,pixels[0],now())==DirectLinkOwner.SOLO
                        &&cycles(cores[0])==frozen&&stateSave(cores[0])==0&&(read(cores[0],SIOCNT,2)&0x80)==0
                        &&(read(cores[0],IF,2)&IRQ)==0&&read(cores[0],SIOMULTI1,2)!=0x2468,
                        "local unlink must retire the parked clock before admitting its queued answer");
                long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                while(!guest.isClosed()&&System.nanoTime()<until)Thread.sleep(1);
                check(guest.isClosed()&&owners[1].render(cores[1],0,pixels[1],now())==DirectLinkOwner.SOLO
                        &&finished(cores[1],SIOMULTI0,0x1357)&&stateSave(cores[1])==0,
                        "peer sees closure but retains its already completed native word and IRQ");
            }
            for(int side=0;side<2;side++)solo[side]=frameSolo(cores[side],0,pixels[side]);
            DirectLanWire[] fresh=pair(keys,cert,workers,approvals);
            try(DirectLanWire host=fresh[0];DirectLanWire guest=fresh[1]){
                start(owners,cores,fresh);
                readyFrames(owners,cores,pixels,solo);
                expectActualTransfer(owners,cores,pixels,0x1357);
                check(approvals.get()==initial+2&&!host.isClosed()&&!guest.isClosed(),
                        "newly approved wire exchanges both native words after local unlink");
            }
            System.out.println("PASS TLS+JNI local unlink with queued native answer: host cancels, peer keeps completed word, fresh transfer succeeds");
        }finally{
            for(int side=0;side<2;side++){
                owners[side].stop();if(cores[side]!=0)close(cores[side]);
            }
        }
    }

    private static void classicUnlinkWithQueuedAnswer(KeyManagerFactory keys,X509Certificate cert,
                                                        ExecutorService workers,AtomicInteger approvals,
                                                        String left,String right)throws Exception{
        int initial=approvals.get();
        long[] cores={open(left),open(right)};
        DirectLinkOwner[] owners={new DirectLinkOwner(),new DirectLinkOwner()};
        int[][] pixels={new int[LEN],new int[LEN]};
        try{
            check(cores[0]!=0&&cores[1]!=0,"open Classic unlink fixtures");
            int[] solo={frameSolo(cores[0],0,pixels[0]),frameSolo(cores[1],0,pixels[1])};
            ClassicAsyncChannel[] first=classicPair(keys,cert,workers,approvals);
            try(AutoCloseable closeHost=first[0]::close;AutoCloseable closeGuest=first[1]::close){
                for(int side=0;side<2;side++)check(owners[side].start(cores[side],side,first[side]),"admit Classic");
                readyFrames(owners,cores,pixels,solo);
                long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                while((read(cores[0],SIOCNT,2)&0x80)==0&&System.nanoTime()<until)
                    check(owners[0].render(cores[0],1,pixels[0],now())!=DirectLinkOwner.SOLO,"Classic host starts the clock");
                check((read(cores[0],SIOCNT,2)&0x80)!=0,"Classic clock is parked");
                long frozen=cycles(cores[0]);
                int word=read(cores[0],SIOMULTI1,2);
                Field rx=ClassicAsyncChannel.class.getDeclaredField("rx");rx.setAccessible(true);
                BlockingQueue<?> waiting=(BlockingQueue<?>)rx.get(first[0]);
                until=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                while((waiting.isEmpty()||!finished(cores[1],SIOMULTI0,0x1357))&&System.nanoTime()<until){
                    check(owners[1].render(cores[1],0,pixels[1],now())!=DirectLinkOwner.SOLO,"Classic guest commits");
                    Thread.sleep(1);
                }
                Object queued=waiting.peek();
                check(queued instanceof DirectLinkOwner.Packet,"actual Classic answer queued");
                DirectLinkOwner.Packet answer=(DirectLinkOwner.Packet)queued;
                check(answer.kind==DirectLinkOwner.ANSWER&&answer.epoch==1&&answer.round==1&&answer.word==0x2468
                        &&answer.baud==0&&waiting.size()==1&&finished(cores[1],SIOMULTI0,0x1357)
                        &&stateSave(cores[0])==5&&(read(cores[0],IF,2)&IRQ)==0&&cycles(cores[0])==frozen,
                        "both endpoints witness the boundary before local unlink");
                owners[0].stopByUser();
                check(owners[0].status().startsWith("Saliste de Link")&&first[0].isClosed()&&waiting.isEmpty()
                        &&owners[0].render(cores[0],0,pixels[0],now())==DirectLinkOwner.SOLO
                        &&cycles(cores[0])==frozen&&(read(cores[0],SIOCNT,2)&0x80)==0
                        &&(read(cores[0],IF,2)&IRQ)==0&&read(cores[0],SIOMULTI1,2)==word&&stateSave(cores[0])==0,
                        "Classic unlink drains the undelivered answer without completing the parked host clock");
                until=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                while(!first[1].isClosed()&&System.nanoTime()<until)Thread.sleep(1);
                check(first[1].isClosed()&&owners[1].render(cores[1],0,pixels[1],now())==DirectLinkOwner.SOLO
                        &&finished(cores[1],SIOMULTI0,0x1357)&&stateSave(cores[1])==0,
                        "Classic peer keeps its already completed IRQ and word but unlocks saves");
            }
            for(int side=0;side<2;side++)solo[side]=frameSolo(cores[side],0,pixels[side]);
            ClassicAsyncChannel[] fresh=classicPair(keys,cert,workers,approvals);
            try(AutoCloseable closeHost=fresh[0]::close;AutoCloseable closeGuest=fresh[1]::close){
                for(int side=0;side<2;side++)check(owners[side].start(cores[side],side,fresh[side]),"admit replacement Classic");
                first[0].close();first[1].close();
                readyFrames(owners,cores,pixels,solo);
                expectActualTransfer(owners,cores,pixels,0x1357);
                check(approvals.get()==initial+2&&!fresh[0].isClosed()&&!fresh[1].isClosed(),
                        "fresh approved Classic completes the same carts despite stale previous close");
            }
            System.out.println("PASS Classic over localhost TCP: unlink clears queued native answer, fresh approved cable completes");
        }finally{
            for(int side=0;side<2;side++){
                owners[side].stop();if(cores[side]!=0)close(cores[side]);
            }
        }
    }

    private static void guestUnlinksBeforeOfferAdmission(KeyManagerFactory keys,X509Certificate cert,
            ExecutorService workers,AtomicInteger approvals,String left,String right)throws Exception{
        final int initial=approvals.get();
        long[] cores={open(left),open(right)};
        DirectLinkOwner[] owners={new DirectLinkOwner(),new DirectLinkOwner()};
        int[][] pixels={new int[LEN],new int[LEN]};
        try{
            check(cores[0]!=0&&cores[1]!=0,"open guest unlink fixtures");
            int[] solo={frameSolo(cores[0],0,pixels[0]),frameSolo(cores[1],0,pixels[1])};
            DirectLanWire[] first=pair(keys,cert,workers,approvals);
            try(DirectLanWire host=first[0];DirectLanWire guest=first[1]){
                start(owners,cores,first);
                readyFrames(owners,cores,pixels,solo);
                BlockingQueue<?> queue=incoming(guest);
                long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                DirectLanWire.Event offer=null;
                while(System.nanoTime()<until&&offer==null){
                    check(owners[0].render(cores[0],1,pixels[0],now())!=DirectLinkOwner.SOLO,"host must approach clock");
                    for(Object packet:queue.toArray()){
                        if(packet instanceof DirectLanWire.Event&&((DirectLanWire.Event)packet).kind==DirectLinkOwner.OFFER)
                            offer=(DirectLanWire.Event)packet;
                    }
                    if(offer==null)Thread.sleep(1);
                }
                check(offer!=null&&offer.epoch==1&&offer.round==1&&offer.word==0x1357&&offer.baud==0,
                        "one exact native offer queued before guest reads it");
                long[] frozen={cycles(cores[0]),cycles(cores[1])};
                check((read(cores[0],SIOCNT,2)&0x80)!=0&&stateSave(cores[0])==5&&stateSave(cores[1])==5,
                        "both locked while queued host clock remains parked");
                owners[1].stopByUser();
                check(owners[1].status().startsWith("Saliste de Link")&&owners[1].render(cores[1],0,pixels[1],now())==DirectLinkOwner.SOLO
                        &&cycles(cores[1])==frozen[1]&&(read(cores[1],IF,2)&IRQ)==0&&read(cores[1],SIOMULTI0,2)!=0x1357
                        &&stateSave(cores[1])==0,"guest unlink never admits queued offer or advances a local frame");
                until=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                while(!host.isClosed()&&System.nanoTime()<until)Thread.sleep(1);
                check(host.isClosed()&&owners[0].render(cores[0],0,pixels[0],now())==DirectLinkOwner.SOLO
                        &&cycles(cores[0])==frozen[0]&&(read(cores[0],SIOCNT,2)&0x80)==0
                        &&(read(cores[0],IF,2)&IRQ)==0&&read(cores[0],SIOMULTI1,2)!=0x2468
                        &&stateSave(cores[0])==0,"host retires pending clock on actual TLS EOF without phantom IRQ");
            }
            for(int side=0;side<2;side++)solo[side]=frameSolo(cores[side],0,pixels[side]);
            DirectLanWire[] fresh=pair(keys,cert,workers,approvals);
            try(DirectLanWire host=fresh[0];DirectLanWire guest=fresh[1]){
                start(owners,cores,fresh);
                readyFrames(owners,cores,pixels,solo);
                expectActualTransfer(owners,cores,pixels,0x1357);
                check(approvals.get()==initial+2&&!host.isClosed()&&!guest.isClosed(),"fresh approved transfer follows guest unlink");
            }
            System.out.println("PASS real TLS+JNI guest unlinks with unadmitted offer: neither IRQ advances; fresh approval exchanges words");
        }finally{
            for(int side=0;side<2;side++){
                owners[side].stop();if(cores[side]!=0)close(cores[side]);
            }
        }
    }

    private static final class RetainedClockWire implements DirectLinkOwner.Channel {
        private final DirectLinkOwner.Channel wire;
        private final int kind,word;
        private int clocks;
        RetainedClockWire(DirectLanWire base,int kind,int word){
            wire=new DirectLanChannel(base);this.kind=kind;this.word=word;
        }
        public boolean send(DirectLinkOwner.Packet p){
            if(!wire.send(p))return false;
            if(p.kind!=DirectLinkOwner.MODE){
                check(p.kind==kind&&p.word==word&&p.epoch==1&&p.round==++clocks&&clocks<=2,
                        "one native packet per successive round, same admitted epoch");
            }else check(p.epoch==1&&p.word==1,"clock fixture must not leave multiplayer");
            return true;
        }
        public DirectLinkOwner.Packet poll(){return wire.poll();}
        public boolean isClosed(){return wire.isClosed();}
        public void close(){wire.close();}
    }

    private static void rejectEarlyAnswers(DirectLinkOwner host, long core, int[] pixels,
                                           DirectLanWire wire, DirectLanWire peer,
                                           int round, int count)throws Exception{
        long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
        long offeredAt=now();
        while((read(core,SIOCNT,2)&0x80)==0&&System.nanoTime()<until){
            check(host.render(core,1,pixels,offeredAt)!=DirectLinkOwner.SOLO,"start native clock "+round);
        }
        check((read(core,SIOCNT,2)&0x80)!=0&&(read(core,IF,2)&IRQ)==0,"fresh clock pending");
        long frozen=cycles(core);
        int previousWord=read(core,SIOMULTI1,2);
        BlockingQueue<?> queue=incoming(wire);
        check(queue.isEmpty(),"no genuine answer before the guest is stepped");
        for(int i=0;i<count;i++)
            check(peer.send(new DirectLanWire.Event(DirectLinkOwner.ANSWER,1,round+1,0x7100+i,0)),
                    "enqueue an authenticated but premature answer");
        until=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
        while(queue.size()<count&&System.nanoTime()<until)Thread.sleep(1);
        check(queue.size()==count,"entire burst buffered before native receive");
        check(host.render(core,1,pixels,offeredAt)==DirectLinkOwner.PENDING
                &&queue.isEmpty()&&host.running()&&cycles(core)==frozen
                &&(read(core,IF,2)&IRQ)==0&&read(core,SIOMULTI1,2)==previousWord
                &&stateSave(core)==5,"refused burst cannot release the clock, write SIO, or unlock saves");
    }

    private static void consecutiveNativeClocks(KeyManagerFactory keys,X509Certificate cert,
                                                  ExecutorService workers,AtomicInteger approvals,
                                                  String left,String right)throws Exception{
        int initial=approvals.get();
        long[] cores={open(left),open(right)};
        DirectLinkOwner[] owners={new DirectLinkOwner(),new DirectLinkOwner()};
        int[][] pixels={new int[LEN],new int[LEN]};
        try{
            check(cores[0]!=0&&cores[1]!=0,"open consecutive-clock fixtures");
            int[] solo={frameSolo(cores[0],0,pixels[0]),frameSolo(cores[1],0,pixels[1])};
            DirectLanWire[] base=pair(keys,cert,workers,approvals);
            try(DirectLanWire a=base[0];DirectLanWire b=base[1]){
                RetainedClockWire host=new RetainedClockWire(a,DirectLinkOwner.OFFER,0x1357);
                RetainedClockWire guest=new RetainedClockWire(b,DirectLinkOwner.ANSWER,0x2468);
                check(owners[0].start(cores[0],0,host)&&owners[1].start(cores[1],1,guest),"admit retained clock");
                readyFrames(owners,cores,pixels,solo);
                rejectEarlyAnswers(owners[0],cores[0],pixels[0],a,b,1,15);
                // Park the host until the actual guest has completed round one
                // and the host has both responses buffered, in known FIFO order.
                guestCommitsBeforeHost(owners,cores,pixels,a);
                Field incoming=DirectLanWire.class.getDeclaredField("incoming");
                incoming.setAccessible(true);
                BlockingQueue<?> pending=(BlockingQueue<?>)incoming.get(a);
                check(pending.size()==1&&host.clocks==1&&guest.clocks==1,
                        "only the authentic native response is initially queued");
                check(b.send(new DirectLanWire.Event(DirectLinkOwner.ANSWER,1,1,0x7777,0)),
                        "send a conflicting duplicate of the admitted round over the same approved wire");
                long queuedUntil=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                while(pending.size()<2&&System.nanoTime()<queuedUntil)Thread.sleep(1);
                Object[] answers=pending.toArray();
                check(answers.length==2,"both same-round answers are buffered before the owner renders");
                for(int n=0;n<2;n++){
                    DirectLanWire.Event answer=(DirectLanWire.Event)answers[n];
                    check(answer.kind==DirectLinkOwner.ANSWER&&answer.epoch==1&&answer.round==1
                            &&answer.baud==0&&answer.word==(n==0?0x2468:0x7777),"ordered answer pair "+n);
                }
                expectActualTransfer(owners,cores,pixels,0x1357);
                check(host.clocks==1&&guest.clocks==1&&pending.isEmpty()
                        &&read(cores[0],SIOMULTI1,2)==0x2468,
                        "duplicate cannot overwrite the first guest word or yield another native clock");
                long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                do {
                    for(int side=0;side<2;side++)
                        check(owners[side].render(cores[side],2,pixels[side],now())!=DirectLinkOwner.SOLO,
                                "native acknowledgement must not retire the wire");
                    if((read(cores[0],IF,2)&IRQ)==0&&(read(cores[1],IF,2)&IRQ)==0)break;
                    Thread.sleep(1);
                }while(System.nanoTime()<until);
                check((read(cores[0],IF,2)&IRQ)==0&&(read(cores[1],IF,2)&IRQ)==0
                        &&host.clocks==1&&guest.clocks==1,"both ROMs acknowledged IRQ without another clock");
                // The conflicting duplicate above counts as one refusal after round
                // one's progress. Another 14 refusals are safe only if that progress
                // replenished the budget used up by the first 15 premature answers.
                rejectEarlyAnswers(owners[0],cores[0],pixels[0],a,b,2,14);
                expectActualTransfer(owners,cores,pixels,0x1357);
                check(host.clocks==2&&guest.clocks==2&&approvals.get()==initial+1
                        &&stateSave(cores[0])==5&&stateSave(cores[1])==5&&!a.isClosed()&&!b.isClosed(),
                        "round two produced a fresh IRQ on each core without reauthorizing or lifting save locks");
            }
            System.out.println("PASS TLS+JNI same-batch duplicate cannot overwrite the first guest word; both cores complete a new round after acknowledging the first IRQ");
            System.out.println("PASS TLS+JNI 15 then 14 premature answers leave both clocks parked; authentic progress resets the refusal budget");
        }finally{
            for(int side=0;side<2;side++){
                owners[side].stop();if(cores[side]!=0)close(cores[side]);
            }
        }
    }

    private static void reverseNativeRolesAfterCarrierLoss(KeyManagerFactory keys,X509Certificate cert,
                                                             ExecutorService workers,AtomicInteger approvals,
                                                             String dual0,String dual1)throws Exception{
        int initial=approvals.get();
        long[] cores={open(dual0),open(dual1)};
        DirectLinkOwner[] owners={new DirectLinkOwner(),new DirectLinkOwner()};
        int[][] pixels={new int[LEN],new int[LEN]};
        try{
            check(cores[0]!=0&&cores[1]!=0,"open both-role fixtures");
            int[] solo={frameSolo(cores[0],0,pixels[0]),frameSolo(cores[1],0,pixels[1])};
            DirectLanWire[] pair=pair(keys,cert,workers,approvals);
            try(DirectLanWire originalHost=pair[0];DirectLanWire originalGuest=pair[1]){
                start(owners,cores,pair);
                readyFrames(owners,cores,pixels,solo);
                check((read(cores[0],SIOCNT,2)&0x30)==0&&(read(cores[1],SIOCNT,2)&0x30)==0x10,
                        "cores start as native player zero and one");
                expectActualTransfer(owners,cores,pixels,0x1357);
                originalHost.close();
                long end=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                while(!originalGuest.isClosed()&&System.nanoTime()<end)Thread.sleep(1);
                check(originalGuest.isClosed(),"peer observes actual local carrier closure");
                for(int side=0;side<2;side++){
                    check(owners[side].render(cores[side],0,pixels[side],now())==DirectLinkOwner.SOLO
                            &&stateSave(cores[side])==0&&stateLoad(cores[side])==0,
                            "same native core releases state only on disconnect");
                    solo[side]=frameSolo(cores[side],2,pixels[side]);
                    check(solo[side]>=0&&(read(cores[side],IF,2)&IRQ)==0,
                            "native game clears old serial IRQ before reverse admission");
                }
            }
            DirectLanWire[] reverse=pair(keys,cert,workers,approvals);
            try(DirectLanWire newHost=reverse[0];DirectLanWire newGuest=reverse[1]){
                SeenEpochs sent=new SeenEpochs(newHost,DirectLinkOwner.OFFER),
                        answered=new SeenEpochs(newGuest,DirectLinkOwner.ANSWER);
                check(owners[1].start(cores[1],0,sent)&&owners[0].start(cores[0],1,answered),
                        "the formerly receiving core now owns the clock");
                readyFrames(owners,cores,pixels,solo);
                check((read(cores[0],SIOCNT,2)&0x30)==0x10&&(read(cores[1],SIOCNT,2)&0x30)==0
                        &&(read(cores[0],IF,2)&IRQ)==0&&(read(cores[1],IF,2)&IRQ)==0
                        &&stateSave(cores[0])==5&&stateSave(cores[1])==5,
                        "new native IDs and save ownership, with no inherited IRQ");
                long end=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                while(System.nanoTime()<end){
                    check(owners[0].render(cores[0],0,pixels[0],now())!=DirectLinkOwner.SOLO
                            &&owners[1].render(cores[1],1,pixels[1],now())!=DirectLinkOwner.SOLO,
                            "start the fresh clock only on the formerly receiving core");
                    if(finished(cores[0],SIOMULTI0,0x2468)&&finished(cores[1],SIOMULTI1,0x1357))break;
                    Thread.sleep(1);
                }
                check(finished(cores[0],SIOMULTI0,0x2468)&&finished(cores[1],SIOMULTI1,0x1357)
                        &&sent.firstWords==1&&answered.firstWords==1&&approvals.get()==initial+2,
                        "one new real exchange reverses both words and raises new IRQs on the same two cores");
            }
            System.out.println("PASS TLS+JNI separately approved reversed native roles after carrier loss exchange exact fresh serial words");
        }finally{
            for(int side=0;side<2;side++){
                owners[side].stop();
                if(cores[side]!=0)close(cores[side]);
            }
        }
    }

    private static void checkStateEnvelope(byte[] image){
        check(image.length>36&&Arrays.equals(Arrays.copyOf(image,8),
                new byte[]{'G','B','A','M','K','S','T',1}),"native metadata marks the exact state format");
        ByteBuffer fields=ByteBuffer.wrap(image).order(ByteOrder.LITTLE_ENDIAN);
        CRC32 crc=new CRC32();crc.update(image,36,image.length-36);
        check(fields.getInt(28)==image.length-36&&fields.getInt(32)==(int)crc.getValue(),
                "saved payload and native CRC agree");
    }
    private static void slotFilesSurviveLiveLink(KeyManagerFactory keys,X509Certificate cert,
                                                 ExecutorService workers,AtomicInteger approvals,
                                                 String left,String right)throws Exception{
        long[] cores={open(left),open(right)};
        DirectLinkOwner[] owners={new DirectLinkOwner(),new DirectLinkOwner()};
        int[][] pixels={new int[LEN],new int[LEN]};
        int[] slots={-1,0,1}; // quick, auto, numbered
        Path[] files={Paths.get(left+".quick.state"),Paths.get(left+".auto.state"),Paths.get(left+".slot1.state")};
        byte[][] before=new byte[slots.length][];
        try{
            check(cores[0]!=0&&cores[1]!=0,"open state isolation fixtures");
            int[] solo={frameSolo(cores[0],0,pixels[0]),frameSolo(cores[1],0,pixels[1])};
            for(int i=0;i<slots.length;i++){
                check(saveSlot(cores[0],slots[i])==0,"seed each host save kind");
                before[i]=Files.readAllBytes(files[i]);
                checkStateEnvelope(before[i]);
            }
            DirectLanWire[] pair=pair(keys,cert,workers,approvals);
            try(DirectLanWire host=pair[0];DirectLanWire guest=pair[1]){
                start(owners,cores,pair);
                readyFrames(owners,cores,pixels,solo);
                expectActualTransfer(owners,cores,pixels,0x1357);
                long watch=cycles(cores[0]);
                for(int i=0;i<slots.length;i++){
                    check(saveSlot(cores[0],slots[i])==5&&loadSlot(cores[0],slots[i])==5,
                            "native must reject both save and load during a live cable");
                    check(Arrays.equals(before[i],Files.readAllBytes(files[i])),
                            "blocked operation changed existing slot bytes");
                }
                check(finished(cores[0],SIOMULTI1,0x2468)&&cycles(cores[0])==watch,
                        "blocked state loads cannot revert or advance the committed native clock");
                owners[0].stopByUser();owners[1].stopByUser();
            }
            for(int i=0;i<slots.length;i++)check(Arrays.equals(before[i],Files.readAllBytes(files[i])),
                    "unlink itself must not rewrite snapshots");
            check(saveSlot(cores[0],0)==0,"explicit autosave after unlink");
            byte[] nowAuto=Files.readAllBytes(files[1]);checkStateEnvelope(nowAuto);
            check(!Arrays.equals(before[1],nowAuto)&&Arrays.equals(before[0],Files.readAllBytes(files[0]))
                    &&Arrays.equals(before[2],Files.readAllBytes(files[2])),
                    "new autosave must affect only its own slot");
            // Both authored carts share the same visible title/header; the
            // linker fixture differs in executable bytes and must not load a
            // valid-CRC snapshot generated from its other local ROM.
            Path guestFile=Paths.get(right+".slot1.state");
            Files.write(guestFile,before[0]);
            long guestBefore=cycles(cores[1]);
            check(loadSlot(cores[1],1)==4&&cycles(cores[1])==guestBefore
                    &&finished(cores[1],SIOMULTI0,0x1357),"same-header wrong-ROM snapshot must not mutate the guest");
            check(loadSlot(cores[0],-1)==0&&(read(cores[0],IF,2)&IRQ)==0,
                    "pre-Link quick-save still restores the correct local game state");
            check(loadSlot(cores[0],0)==0&&finished(cores[0],SIOMULTI1,0x2468),
                    "post-Link autosave restores the later committed local state");
            System.out.println("PASS real TLS+JNI save isolation: live Link leaves quick/auto/slot byte-exact; valid CRC and ROM binding survive voluntary unlink");
        }finally{
            for(int side=0;side<2;side++){
                owners[side].stop();if(cores[side]!=0)close(cores[side]);
            }
        }
    }
    public static void main(String[] args)throws Exception{
        System.load(args[0]);
        KeyStore store=KeyStore.getInstance("PKCS12");
        char[] pass="lab-only-password".toCharArray();
        try(InputStream in=Files.newInputStream(Paths.get(args[1]))){store.load(in,pass);}
        KeyManagerFactory keys=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());keys.init(store,pass);
        X509Certificate cert=(X509Certificate)store.getCertificate("test");
        ExecutorService workers=Executors.newSingleThreadExecutor();
        long[] cores={open(args[2]),open(args[3])};
        DirectLinkOwner[] owners={new DirectLinkOwner(),new DirectLinkOwner()};
        int[][] pixels={new int[LEN],new int[LEN]};
        AtomicInteger approvals=new AtomicInteger();
        try{
            check(cores[0]!=0&&cores[1]!=0,"open authored carts");
            int[] solo={frameSolo(cores[0],0,pixels[0]),frameSolo(cores[1],0,pixels[1])};
            check(solo[0]>=0&&solo[1]>=0,"fixture enters standard multiplayer mode");
            DirectLanWire[] retired=pair(keys,cert,workers,approvals);
            try(DirectLanWire oldHost=retired[0];DirectLanWire oldGuest=retired[1]){
                start(owners,cores,retired);
                expectMultiplayerReadyPins(cores,false);
                readyFrames(owners,cores,pixels,solo);
                expectMultiplayerReadyPins(cores,true);
                long before=cycles(cores[1]);
                oldHost.close();
                long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                while(!oldGuest.isClosed()&&System.nanoTime()<until)Thread.sleep(1);
                check(oldGuest.isClosed(),"authenticated guest must see actual peer socket closure");
                check(owners[1].render(cores[1],0,pixels[1],now())==DirectLinkOwner.SOLO
                    &&owners[1].status().startsWith("Se perdió la conexión"),"guest native Link must retire on EOF");
                check(owners[0].render(cores[0],0,pixels[0],now())==DirectLinkOwner.SOLO,"host native Link must retire");
                expectMultiplayerReadyPins(cores,false);
                for(int side=0;side<2;side++){
                    solo[side]=frameSolo(cores[side],0,pixels[side]);
                    check(solo[side]>=0&&stateSave(cores[side])==0&&stateLoad(cores[side])==0,
                        "same core must recover solo and real state writes after teardown");
                }
                check(cycles(cores[1])>before,"guest resumes real emulated cycles");
                DirectLanWire[] fresh=pair(keys,cert,workers,approvals);
                try(DirectLanWire freshHost=fresh[0];DirectLanWire freshGuest=fresh[1]){
                    start(owners,cores,fresh);
                    oldHost.close();oldGuest.close();
                    readyFrames(owners,cores,pixels,solo);
                    expectMultiplayerReadyPins(cores,true);
                    check(approvals.get()==2&&!freshHost.isClosed()&&!freshGuest.isClosed(),
                        "fresh transport requires a fresh confirmation and is independent of old teardown");
                    for(int side=0;side<2;side++)owners[side].stopByUser();
                }
            }
            expectMultiplayerReadyPins(cores,false);
            System.out.println("PASS exact TLS+JNI RCNT.SD reflects negotiated multiplayer readiness through EOF, rejoin and unlink");
            for(int side=0;side<2;side++)check(stateSave(cores[side])==0,"second retirement restores local save");
            System.out.println("PASS real TLS+JNI: peer EOF restores solo, same native cores readmit a fresh explicitly approved wire");
            interruptedTransferThenFreshClock(keys,cert,workers,approvals,args[4],args[5],false);
            interruptedTransferThenFreshClock(keys,cert,workers,approvals,args[6],args[7],true);
            hostCommitsBeforeGuest(keys,cert,workers,approvals,args[8],args[9]);
            voluntaryMenuReentry(keys,cert,workers,approvals,args[10],args[11]);
            guestMenuReentry(keys,cert,workers,approvals,args[26],args[29]);
            simultaneousMenuReentry(keys,cert,workers,approvals,args[10],args[29]);
            voluntaryLanToClassic(keys,cert,workers,approvals,args[12],args[13]);
            classicReadyHalfClose(keys,cert,workers,approvals,args[16],args[17]);
            classicCutThenFreshLan(keys,cert,workers,approvals,args[16],args[17]);
            slotFilesSurviveLiveLink(keys,cert,workers,approvals,args[14],args[15]);
            silentPeerDeadline(keys,cert,workers,approvals,args[18],args[19],false);
            silentPeerDeadline(keys,cert,workers,approvals,args[18],args[19],true);
            queuedAnswerAtDeadline(keys,cert,workers,approvals,args[20],args[21],false);
            queuedAnswerAtDeadline(keys,cert,workers,approvals,args[20],args[21],true);
            orderedExitAfterAnswer(keys,cert,workers,approvals,args[22],args[23]);
            orderedExitAfterGuestOffer(keys,cert,workers,approvals,args[22],args[23],false);
            orderedExitAfterGuestOffer(keys,cert,workers,approvals,args[22],args[28],true);
            refuseSecondWireWhileClockParked(keys,cert,workers,approvals,args[24],args[25]);
            localUnlinkWithQueuedAnswer(keys,cert,workers,approvals,args[22],args[23]);
            classicUnlinkWithQueuedAnswer(keys,cert,workers,approvals,args[31],args[32]);
            guestUnlinksBeforeOfferAdmission(keys,cert,workers,approvals,args[22],args[23]);
            consecutiveNativeClocks(keys,cert,workers,approvals,args[26],args[27]);
            reverseNativeRolesAfterCarrierLoss(keys,cert,workers,approvals,args[26],args[30]);
            allNativeBauds(keys,cert,workers,approvals,args[4],args[5]);
        }finally{
            for(int side=0;side<2;side++){
                owners[side].stop();if(cores[side]!=0)close(cores[side]);
            }
            workers.shutdownNow();
        }
    }
}
