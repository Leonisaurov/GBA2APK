package com.gitsnup.mgbaandroid;

import java.io.InputStream;
import java.lang.reflect.Field;
import java.net.InetAddress;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.security.KeyStore;
import java.security.cert.X509Certificate;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import javax.net.ssl.KeyManagerFactory;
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
                readyFrames(owners,cores,pixels,solo);
                long before=cycles(cores[1]);
                oldHost.close();
                long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                while(!oldGuest.isClosed()&&System.nanoTime()<until)Thread.sleep(1);
                check(oldGuest.isClosed(),"authenticated guest must see actual peer socket closure");
                check(owners[1].render(cores[1],0,pixels[1],now())==DirectLinkOwner.SOLO
                    &&owners[1].status().startsWith("Se perdió la conexión"),"guest native Link must retire on EOF");
                check(owners[0].render(cores[0],0,pixels[0],now())==DirectLinkOwner.SOLO,"host native Link must retire");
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
                    check(approvals.get()==2&&!freshHost.isClosed()&&!freshGuest.isClosed(),
                        "fresh transport requires a fresh confirmation and is independent of old teardown");
                    for(int side=0;side<2;side++)owners[side].stopByUser();
                }
            }
            for(int side=0;side<2;side++)check(stateSave(cores[side])==0,"second retirement restores local save");
            System.out.println("PASS real TLS+JNI: peer EOF restores solo, same native cores readmit a fresh explicitly approved wire");
            interruptedTransferThenFreshClock(keys,cert,workers,approvals,args[4],args[5],false);
            interruptedTransferThenFreshClock(keys,cert,workers,approvals,args[6],args[7],true);
        }finally{
            for(int side=0;side<2;side++){
                owners[side].stop();if(cores[side]!=0)close(cores[side]);
            }
            workers.shutdownNow();
        }
    }
}
