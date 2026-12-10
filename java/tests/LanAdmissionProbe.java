package com.gba2apk.game;

import java.io.IOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.util.concurrent.*;

public final class LanAdmissionProbe {
    private static final InetAddress LOCAL=InetAddress.getLoopbackAddress();
    private static void check(boolean ok,String why){if(!ok)throw new AssertionError(why);}
    private static final byte[] FRAME={0x47,0x42,0x4c,0x31,0,4,'L','A','N',1};
    private static void drip(Socket socket)throws Exception{
        for(byte b:FRAME){socket.getOutputStream().write(b);socket.getOutputStream().flush();Thread.sleep(25);}
    }
    private static void deadline()throws Exception{
        ExecutorService worker=Executors.newSingleThreadExecutor();
        try(ServerSocket listener=new ServerSocket(0,1,LOCAL);
            Socket guest=new Socket(LOCAL,listener.getLocalPort());Socket host=listener.accept()){
            // Control reproducer: per-read timeout does not enforce a total frame duration.
            guest.setSoTimeout(150);
            Future<?> old=worker.submit(()->{drip(host);return null;});
            long start=System.nanoTime();
            LinkConnection link=LinkConnection.over(guest.getInputStream(),guest.getOutputStream(),guest);
            check(LanDiscoveryPolicy.approved(link.receive()),"old idle timeout allows drip");
            check(TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-start)>=175,"drip should overrun 150ms total");
            old.get(2,TimeUnit.SECONDS);
        }finally{worker.shutdownNow();}
        ExecutorService dripper=Executors.newSingleThreadExecutor();
        try(ServerSocket listener=new ServerSocket(0,1,LOCAL);
            Socket guest=new Socket(LOCAL,listener.getLocalPort());Socket host=listener.accept()){
            LanDiscoveryPolicy.ApprovalInput bounded=new LanDiscoveryPolicy.ApprovalInput(guest,150);
            dripper.submit(()->{try{drip(host);}catch(IOException expected){}return null;});
            try(LinkConnection link=LinkConnection.over(bounded,guest.getOutputStream(),guest)){
                try{link.receive();throw new AssertionError("drip bypassed absolute deadline");}
                catch(SocketTimeoutException expected){}
                check(guest.isClosed(),"timed-out link closes transport");
                link.close();link.close();
            }
        }finally{dripper.shutdownNow();}
    }
    private static void noMarkerAndApproval()throws Exception{
        try(ServerSocket listener=new ServerSocket(0,1,LOCAL);
            Socket guest=new Socket(LOCAL,listener.getLocalPort());Socket host=listener.accept()){
            LanDiscoveryPolicy.ApprovalInput bounded=new LanDiscoveryPolicy.ApprovalInput(guest,60);
            try(LinkConnection link=LinkConnection.over(bounded,guest.getOutputStream(),guest)){
                try{link.receive();throw new AssertionError("silent host admitted");}
                catch(SocketTimeoutException expected){}
            }
        }
        try(ServerSocket listener=new ServerSocket(0,1,LOCAL);
            Socket guest=new Socket(LOCAL,listener.getLocalPort());Socket host=listener.accept()){
            LanDiscoveryPolicy.ApprovalInput bounded=new LanDiscoveryPolicy.ApprovalInput(guest,2000);
            try(LinkConnection c=LinkConnection.over(bounded,guest.getOutputStream(),guest);
                LinkConnection p=LinkConnection.over(host.getInputStream(),host.getOutputStream(),host)){
                p.send(LanDiscoveryPolicy.approval());
                check(LanDiscoveryPolicy.approved(c.receive()),"expected consent frame");
                bounded.admit();check(guest.getSoTimeout()==0,"clear admission timeout");
                p.send(new byte[]{7});check(c.receive()[0]==7,"protocol remains usable after admission");
            }
        }
    }
    private static void cancelWaitingTcp()throws Exception{
        ExecutorService worker=Executors.newSingleThreadExecutor();
        LinkAttempt attempt=new LinkAttempt();
        TcpLink.Listener listener=attempt.own(TcpLink.listen(LOCAL,0));
        try{
            CountDownLatch waiting=new CountDownLatch(1);
            Future<?> accept=worker.submit(()->{
                waiting.countDown();
                try{listener.acceptPeer(4000);throw new AssertionError("accepted after cancel");}
                catch(IOException expected){}
            });
            check(waiting.await(1,TimeUnit.SECONDS),"accept worker began");
            check(attempt.cancel()==listener&&attempt.cancel()==null,"single pending close");
            listener.close();listener.close();accept.get(1,TimeUnit.SECONDS);
        }finally{worker.shutdownNow();}
    }
    public static void main(String[] args)throws Exception{
        deadline();noMarkerAndApproval();cancelWaitingTcp();
        LanDiscoveryPolicy.Consent denied=new LanDiscoveryPolicy.Consent(1000);
        denied.decide(false);denied.decide(true);check(!denied.await(),"late accept after cancel");
        LanDiscoveryPolicy.Consent accepted=new LanDiscoveryPolicy.Consent(1000);
        accepted.decide(true);accepted.decide(false);check(accepted.await(),"dismissal after approval");
        LanDiscoveryPolicy.Consent expired=new LanDiscoveryPolicy.Consent(10);
        check(!expired.await(),"expired confirmation");expired.decide(true);
        check(!expired.await(),"late accept after expiry");
        System.out.println("PASS LAN admission whole-frame deadline, silent host, one-shot consent, TCP cancellation and double close");
    }
}
