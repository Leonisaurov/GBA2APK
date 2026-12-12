package com.gitsnup.mgbaandroid;

import java.io.IOException;
import java.util.ArrayDeque;
import java.util.Queue;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

public final class UsbBoundConnectTest {
    static final int LOCAL=0xc0a83102,PEER=0xc0a83103;
    static final UsbRouteLease.Route ROUTE=new UsbRouteLease.Route("usb0",LOCAL,24,
        java.util.Collections.singletonList(new UsbRouteLease.Path("usb0",LOCAL,24,false,true)));
    static final String USB="selected-usb",DEFAULT="default-wifi";
    static int controls;
    static void check(boolean yes,String message){controls++;if(!yes)throw new AssertionError(message);}
    static final class Wire implements UsbBoundConnect.Transport {
        final CountDownLatch entered=new CountDownLatch(1),closed=new CountDownLatch(1);
        final boolean block;
        volatile String network=DEFAULT;
        volatile int connects,closes;
        Wire(boolean block){this.block=block;}
        @Override public void connect(int address,int port,int timeout)throws IOException{
            if(closes!=0)throw new IOException("closed");
            connects++;entered.countDown();
            if(!USB.equals(network)||address!=PEER||port!=5555||timeout!=3000)
                throw new AssertionError("connect before bound: "+network);
            if(block){
                try{if(!closed.await(5,TimeUnit.SECONDS))throw new AssertionError("open socket leaked");}
                catch(InterruptedException interrupted){Thread.currentThread().interrupt();throw new IOException(interrupted);}
                throw new IOException("retired during connect");
            }
        }
        @Override public synchronized void close(){closes++;closed.countDown();}
    }
    static final class Binder implements UsbBoundConnect.Binder<String,Wire> {
        final Queue<Wire> wires=new ArrayDeque<>();
        int binds,allocations;
        boolean fail;
        @Override public synchronized Wire allocate(){allocations++;return wires.remove();}
        @Override public void bind(String n,Wire s)throws IOException{
            binds++;
            if(fail)throw new IOException("OS refused selected bind");
            s.network=n;
        }
    }
    static final class Receipt implements UsbBoundConnect.Receipt<Wire> {
        int success,failures;
        Wire visible;
        @Override public void established(Wire s){success++;visible=s;}
        @Override public void failed(IOException e){failures++;}
    }
    static final class Model {
        final UsbRouteLease<String> lease=new UsbRouteLease<>();
        final Binder binder=new Binder();
        final Queue<Runnable> workers=new java.util.concurrent.ConcurrentLinkedQueue<>(), ui=new java.util.concurrent.ConcurrentLinkedQueue<>();
        final UsbBoundConnect<String,Wire> dial=new UsbBoundConnect<>(lease,binder,workers::add,ui::add);
        final Receipt receipt=new Receipt();
        UsbBoundConnect<String,Wire>.Attempt ready(){
            UsbBoundConnect<String,Wire>.Attempt a=dial.select(USB,ROUTE,true);
            lease.capabilities(a.ticket(),USB,true);
            lease.address(a.ticket(),USB,ROUTE);
            lease.blocked(a.ticket(),USB,false);
            return a;
        }
        void drain(){for(Runnable next;(next=ui.poll())!=null;)next.run();}
    }
    public static void main(String[] ignored)throws Exception{
        Model m=new Model();
        Wire s=new Wire(false);
        m.binder.wires.add(s);
        check(m.dial.select(USB,ROUTE,false)==null,"implicit consent");
        UsbRouteLease.Route defaultOnly=new UsbRouteLease.Route("usb0",LOCAL,24,
            java.util.Collections.singletonList(new UsbRouteLease.Path("usb0",0,0,true,true)));
        var noPath=m.dial.select(USB,defaultOnly,true);
        m.lease.capabilities(noPath.ticket(),USB,true);
        m.lease.address(noPath.ticket(),USB,defaultOnly);
        m.lease.blocked(noPath.ticket(),USB,false);
        check(!m.dial.start(noPath,PEER,5555,()->true,m.receipt)&&m.binder.allocations==0
            &&m.workers.isEmpty(),"prefix alone reached socket allocator");
        m.lease.retire(noPath.ticket());
        var a=m.dial.select(USB,ROUTE,true);
        check(!m.dial.start(a,PEER,5555,()->true,m.receipt)&&m.binder.allocations==0,"before callback readiness");
        m.lease.retire(a.ticket());
        a=m.ready();
        check(!m.dial.start(a,0x08080808,5555,()->true,m.receipt)&&m.binder.allocations==0,"public address");
        check(!m.dial.start(a,PEER,0,()->true,m.receipt),"invalid port");
        check(m.dial.start(a,PEER,5555,()->true,m.receipt),"exact route requested");
        check(!m.dial.start(a,PEER,5555,()->true,m.receipt),"duplicated dial");
        m.workers.remove().run();m.drain();
        check(m.binder.binds==1&&s.connects==1&&m.receipt.visible==s&&USB.equals(s.network),"exact bind before connect");
        m.lease.retire(a.ticket());check(s.closes==1,"established wire close");

        Wire failing=new Wire(false);
        m.binder.wires.add(failing);
        m.binder.fail=true;
        a=m.ready();check(m.dial.start(a,PEER,5555,()->true,m.receipt),"bind-failure setup");
        m.workers.remove().run();
        check(failing.connects==0&&failing.closes==1&&DEFAULT.equals(failing.network),"no fallback on bind failure");
        m.drain();check(m.receipt.success==1&&m.receipt.failures==1&&failing.closes==1,"single failure/close");
        m.binder.fail=false;
        Wire queued=new Wire(false);
        m.binder.wires.add(queued);
        a=m.ready();
        check(m.dial.start(a,PEER,5555,()->true,m.receipt),"queued test");
        m.lease.retire(a.ticket());m.workers.remove().run();
        check(m.binder.wires.remove()==queued&&queued.connects==0&&queued.closes==0,"retired before allocation");

        Wire pending=new Wire(true),next=new Wire(false);
        m.binder.wires.add(pending);m.binder.wires.add(next);
        a=m.ready();check(m.dial.start(a,PEER,5555,()->true,m.receipt),"pending setup");
        AtomicReference<Throwable> unexpected=new AtomicReference<>();
        Runnable body=m.workers.remove();
        Thread worker=new Thread(()->{try{body.run();}catch(Throwable t){unexpected.set(t);}});
        worker.start();
        check(pending.entered.await(5,TimeUnit.SECONDS),"blocked connect not reached");
        m.lease.lost(a.ticket(),USB);
        check(pending.closes==1&&next.closes==0,"lost retired only its socket");
        var replacement=m.ready();
        check(m.dial.start(replacement,PEER,5555,()->true,m.receipt),"replacement setup");
        m.workers.remove().run();worker.join(5000);
        check(!worker.isAlive()&&unexpected.get()==null,"old connect did not unwind");
        m.drain();
        check(m.receipt.success==2&&m.receipt.failures==1&&m.receipt.visible==next
            &&next.closes==0&&pending.closes==1,"stale completion or cross-close");
        m.lease.retire(replacement.ticket());
        check(next.closes==1,"replacement closes itself");

        Wire late=new Wire(false);
        m.binder.wires.add(late);
        a=m.ready();check(m.dial.start(a,PEER,5555,()->true,m.receipt),"late completion setup");
        m.workers.remove().run();
        m.lease.retire(a.ticket());m.drain();
        check(m.receipt.success==2&&late.closes==1,"closed stream escaped to owner");
        System.out.println("LINK_USB_BOUND_CONNECT_HOST_OK controls="+controls);
    }
}
