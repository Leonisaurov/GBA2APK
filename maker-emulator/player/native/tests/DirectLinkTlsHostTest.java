package com.gitsnup.mgbaandroid;

import java.io.InputStream;
import java.net.InetAddress;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.security.KeyStore;
import java.security.cert.X509Certificate;
import java.util.ArrayDeque;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.LockSupport;
import javax.net.ssl.KeyManagerFactory;
import static com.gitsnup.mgbaandroid.DirectLinkHostTest.*;

public final class DirectLinkTlsHostTest {
    private static final long FRAME_NS=16_742_706L, PAUSE_NS=TimeUnit.MILLISECONDS.toNanos(45);
    private static final int OFFER=DirectLinkOwner.OFFER,ANSWER=DirectLinkOwner.ANSWER;
    private static final class Experiment {
        final boolean drop;
        final CountDownLatch started=new CountDownLatch(2);
        final CyclicBarrier finish=new CyclicBarrier(2);
        volatile boolean holding,release,finishedHold;
        Experiment(boolean drop){this.drop=drop;}
    }
    private static final class Wire implements DirectLinkOwner.Channel {
        final DirectLinkOwner.Channel socket;
        final int side;
        final Experiment e;
        final int[][] sent=new int[4][3];
        final ArrayDeque<DirectLinkOwner.Packet> held=new ArrayDeque<>();
        boolean heldOnce;
        Wire(DirectLinkOwner.Channel socket,int side,Experiment e){this.socket=socket;this.side=side;this.e=e;}
        public boolean send(DirectLinkOwner.Packet p){
            check(p.valid() && p.epoch<sent.length,"expected small, typed traffic only");
            if(side==1 && !heldOnce && p.kind==ANSWER && p.epoch==1 && p.round==1) {
                heldOnce=true;
                held.add(p);
                e.holding=true;
                return true;
            }
            if(!held.isEmpty()) {
                check(held.size()<8,"ordered test delay exceeds bound");
                held.add(p);
                return true;
            }
            return put(p);
        }
        private boolean put(DirectLinkOwner.Packet p){
            if(!socket.send(p))return false;
            ++sent[(int)p.epoch][p.kind];
            return true;
        }
        public DirectLinkOwner.Packet poll(){
            if(side==1 && e.release && !e.finishedHold) {
                if(e.drop) {
                    held.clear();
                    e.finishedHold=true; // Publish the held-answer decision before EOF can reach the host.
                    socket.close();
                } else {
                    while(!held.isEmpty()) check(put(held.remove()),"TLS writer rejected a released answer");
                    e.finishedHold=true;
                }
            }
            return socket.poll();
        }
        public boolean isClosed(){return socket.isClosed();}
        public void close(){held.clear();socket.close();}
    }
    private static int stat(long core,int field){return read(core,BASE+4*field,4);}

    private static long player(String rom,int role,Wire wire,Experiment e) throws Exception {
        final Thread owner=Thread.currentThread();
        long core=open(rom);
        check(core!=0,"create Direct");
        DirectLinkOwner session=new DirectLinkOwner();
        int[] pixels=new int[LEN];
        long firstPark=-1,lastCycles=-1,parked=0;
        int displayed=0;
        try {
            check(session.start(core,role,wire),session.status());
            check(stateSave(core)==5 && stateLoad(core)==5,"Link blocks save states on this owner");
            e.started.countDown();
            check(e.started.await(3,TimeUnit.SECONDS),"other signed channel's owner did not start");
            // Deliberately different clocks; still use the normal owner pacing.
            if(role==1) LockSupport.parkNanos(TimeUnit.MILLISECONDS.toNanos(6));
            long start=System.nanoTime(),deadline=start+TimeUnit.SECONDS.toNanos(10),next=start;
            for(;;) {
                check(Thread.currentThread()==owner,"native threading contract");
                long now=System.nanoTime();
                check(now<deadline,"guest timed out: "+role+" "+session.status());
                int rendered=session.render(core,0,pixels,TimeUnit.NANOSECONDS.toMillis(now-start));
                if(role==0 && e.holding && !e.release){
                    check(rendered==DirectLinkOwner.PENDING,"host must not publish a frame during delayed answer");
                    long c=cycles(core);
                    if(firstPark<0){firstPark=now;lastCycles=c;}
                    else check(c==lastCycles,"host virtual cycles advanced before the peer's response");
                    if(now-firstPark>=PAUSE_NS){parked=now-firstPark;e.release=true;}
                }
                if(rendered==DirectLinkOwner.SOLO){
                    check(e.drop,"unexpected disconnect: "+role+" "+session.status());
                    if(role==0) {
                        check(e.finishedHold && e.release && lastCycles>=0,"host observed socket closure during a held answer");
                        check(stat(core,2)==0,"host fabricated an unanswered cable transfer");
                        check(session.status().contains("desconectó"),"expected a socket closure, not timer: "+session.status());
                        check(wire.sent[1][OFFER]==1,"host duplicated a pending cable request");
                    }
                    int frame=frameSolo(core,0,pixels);
                    check(frame>=0,"solo frame failed after socket close: role="+role+" frame="+frame);
                    int saved=stateSave(core);
                    check(saved==0,"solo save failed after socket close: role="+role+" result="+saved);
                    if(role==0)check(cycles(core)>lastCycles,"solo CPU clock must advance after cancellation");
                    return role==0?TimeUnit.NANOSECONDS.toMillis(now-firstPark):0;
                }
                if(!e.drop){
                    check(stat(core,4)==0,"game port mismatch role="+role+" stage="+stat(core,3)+" error="+stat(core,4));
                    if(stat(core,7)==1) {
                        check(stat(core,1)==1 && stat(core,2)==8 && stat(core,6)==255 && e.finishedHold,
                            "two complete rounds over the same authenticated connection");
                        int kind=role==0?OFFER:ANSWER;
                        check(wire.sent[1][kind]==4 && wire.sent[2][kind]==4,"four exact cable transactions per epoch");
                        check(displayed>=15 && read(core,0x0e000008,1)==(role==0?0x62:0xae),"real frames and private local saves");
                        if(role==0)check(cycles(core)>lastCycles,"emulated clock resumes after releasing the real answer");
                        check(read(core,0x0e00000c,1)==0x13,"guest persisted intended multiplayer result locally");
                        e.finish.await(3,TimeUnit.SECONDS);
                        session.stop();
                        check(frameSolo(core,0,pixels)>=0 && stateSave(core)==0,"local frames and states after normal unlink");
                        return role==0?TimeUnit.NANOSECONDS.toMillis(parked):0;
                    }
                }
                if(rendered>=0){
                    ++displayed;
                    next=Math.max(next+FRAME_NS,System.nanoTime());
                    long sleep=next-System.nanoTime();
                    if(sleep>0)LockSupport.parkNanos(sleep);
                } else LockSupport.parkNanos(500_000L);
            }
        } finally {
            session.stop();
            close(core);
        }
    }
    static long runChannels(String left,String right,boolean drop,DirectLinkOwner.Channel host,
            DirectLinkOwner.Channel guest,ExecutorService threads) throws Exception {
        Experiment e=new Experiment(drop);
        Future<Long> a=threads.submit(()->player(left,0,new Wire(host,0,e),e));
        Future<Long> b=threads.submit(()->player(right,1,new Wire(guest,1,e),e));
        try {
            long ms=a.get(15,TimeUnit.SECONDS);
            b.get(15,TimeUnit.SECONDS);
            check(ms>=TimeUnit.NANOSECONDS.toMillis(PAUSE_NS),"did not observe a real wall-clock pause");
            return ms;
        } finally {
            a.cancel(true);b.cancel(true);
        }
    }
    private static void scenario(KeyManagerFactory km,X509Certificate cert,String left,String right,boolean drop) throws Exception {
        InetAddress loopback=InetAddress.getByAddress(new byte[]{127,0,0,1});
        ExecutorService threads=Executors.newFixedThreadPool(3,r->{Thread t=new Thread(r,"DirectLinkTlsTest");t.setDaemon(true);return t;});
        try(DirectLanTls.Host h=new DirectLanTls.Host(loopback,km.getKeyManagers(),cert,true)){
            Future<DirectLanTls.AuthorizedStream> accepted=threads.submit(()->h.acceptChannel(()->true));
            // Real pin and invitation-token checks in production source.
            try(DirectLanWire guest=new DirectLanWire(DirectLanTls.joinChannel(DirectLanTls.parse(h.invite.encode(),true)));
                DirectLanWire host=new DirectLanWire(accepted.get(8,TimeUnit.SECONDS))){
                long ms=runChannels(left,right,drop,new DirectLanChannel(host),new DirectLanChannel(guest),threads);
                System.out.println(drop
                    ?"PASS TLS+JNI disconnect: host waited "+ms+" ms without virtual advance, no false transfer, local state file writable"
                    :"PASS TLS+JNI: two independently paced stock players re-entered Link, eight transfers per guest; host parked for at least "+ms+" ms");
            }
        } finally{threads.shutdownNow();}
    }
    public static void main(String[] args) throws Exception{
        System.load(args[0]);
        KeyStore store=KeyStore.getInstance("PKCS12");
        char[] pass="lab-only-password".toCharArray();
        try(InputStream in=Files.newInputStream(Paths.get(args[1]))){store.load(in,pass);}
        KeyManagerFactory km=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
        km.init(store,pass);
        X509Certificate cert=(X509Certificate)store.getCertificate("test");
        scenario(km,cert,args[2],args[3],false);
        scenario(km,cert,args[4],args[5],true);
    }
}
