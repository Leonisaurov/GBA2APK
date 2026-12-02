package com.gba2apk.game;

import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;

/** Loopback transport and real framing; Wi-Fi discovery results are modeled separately. */
public final class LanRoundLossProbe {
    private static final int MODE=MultiplayerSerial.MODE|MultiplayerSerial.IRQ;
    private static final InetAddress LOOPBACK=InetAddress.getLoopbackAddress();
    private static final class Clock implements MultiplayerSession.Clock {
        long tick;
        public long nowNanos(){return tick;}
    }
    private static void need(boolean ok,String why){if(!ok)throw new AssertionError(why);}
    private static void await(BooleanSupplier done,MultiplayerSession... pump)throws Exception{
        long end=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
        while(!done.getAsBoolean()){
            for(MultiplayerSession session:pump)session.pump();
            need(System.nanoTime()-end<0,"local I/O did not make progress");
            Thread.sleep(1);
        }
    }
    private static void run(MultiplayerSerial parent,MultiplayerSerial child,Clock clock,
                            MultiplayerSession stale,boolean expire)throws Exception{
        try(ServerSocket listener=new ServerSocket(0,1,LOOPBACK);
            Socket guest=new Socket(LOOPBACK,listener.getLocalPort());
            Socket host=listener.accept()){
            host.setSoTimeout(2000);
            LanDiscoveryPolicy.ApprovalInput bounded=new LanDiscoveryPolicy.ApprovalInput(guest,2000);
            try(LinkConnection parentWire=LinkConnection.over(host.getInputStream(),host.getOutputStream(),host);
                LinkConnection childWire=LinkConnection.over(bounded,guest.getOutputStream(),guest)){
                LanDiscoveryPolicy.Consent consent=new LanDiscoveryPolicy.Consent(2000);
                consent.decide(true);
                need(consent.await(),"explicit consent");
                parentWire.send(LanDiscoveryPolicy.approval());
                need(LanDiscoveryPolicy.approved(childWire.receive()),"real framed admission");
                bounded.admit();host.setSoTimeout(0);
                try(LinkMailbox pm=new LinkMailbox(parentWire);LinkMailbox cm=new LinkMailbox(childWire)){
                    MultiplayerSession ps=new MultiplayerSession(parent,false,pm,clock,10,5);
                    MultiplayerSession cs=new MultiplayerSession(child,true,cm,clock,10,5);
                    parent.writeControl(MODE);child.writeControl(MODE);
                    await(()->parent.ready()&&child.ready(),ps,cs);
                    if(stale!=null){
                        stale.disconnect();
                        need(parent.ready()&&child.ready(),"old timeout cannot detach replacement");
                    }
                    parent.writeSend(expire?0x1111:0xa135);child.writeSend(expire?0x2222:0xb246);
                    need(ps.startRound(),"parent started after approval");
                    if(expire){
                        // Child has latched REQUEST and queued its reply, but the
                        // parent does not poll I/O before the exact deadline.
                        await(child::busy,cs);
                        need(parent.busy()&&ps.isLive()&&pm.isOpen(),"parent pending on intact TCP");
                        clock.tick+=5;
                        ps.pump();
                        need(!ps.isLive()&&!parent.busy()&&pm.isOpen(),"protocol deadline, not socket EOF");
                        need((parent.readControl()&MultiplayerSerial.ERROR)!=0&&
                             parent.readReceive(0)==0xffff,"late reply didn't commit");
                        need(parent.takeInterrupt()&&!parent.takeInterrupt(),"parent abort IRQ once");
                        pm.close();pm.close(); // what the owner schedules off-thread
                        await(()->!cs.isLive(),cs);
                        need(!child.busy()&&child.readReceive(0)==0xffff,"remote drop clears pending reply");
                        need(child.takeInterrupt()&&!child.takeInterrupt(),"peer abort IRQ once");
                        run(parent,child,clock,ps,false);
                    }else{
                        await(()->!parent.busy()&&!child.busy()&&child.readReceive(0)==0xa135,ps,cs);
                        need(parent.readReceive(0)==0xa135&&parent.readReceive(1)==0xb246&&
                             child.readReceive(1)==0xb246,"fresh pair commits only fresh words");
                    }
                }
            }
        }
    }
    public static void main(String[] args)throws Exception{
        run(new MultiplayerSerial(false),new MultiplayerSerial(true),new Clock(),null,true);
        System.out.println("PASS admitted TCP pair, exact round timeout, pending peer drop and clean reconnect");
    }
}
