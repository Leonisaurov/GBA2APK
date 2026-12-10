package com.gba2apk.game;

import java.net.InetAddress;
import java.util.ArrayDeque;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;

public final class MultiplayerSessionProbe {
    private static void check(boolean value,String what){if(!value)throw new AssertionError(what);}
    private static final int MODE=MultiplayerSerial.MODE|MultiplayerSerial.IRQ;

    private static final class Queue implements MultiplayerSession.Mailbox {
        final ArrayDeque<byte[]> inbox=new ArrayDeque<>();
        Queue peer;
        boolean open=true,closeOnPoll;
        @Override public boolean isOpen(){return open;}
        @Override public boolean offer(byte[] b){return open&&peer.open&&peer.inbox.offer(b);}
        @Override public byte[] poll(){
            byte[] frame=inbox.poll();
            if(closeOnPoll){closeOnPoll=false;open=false;}
            return frame;
        }
    }
    private static final class Pair {
        final Queue pm=new Queue(),cm=new Queue();
        final MultiplayerSerial p=new MultiplayerSerial(false),c=new MultiplayerSerial(true);
        final MultiplayerSession ps=new MultiplayerSession(p,false,pm),cs=new MultiplayerSession(c,true,cm);
        Pair(){pm.peer=cm;cm.peer=pm;}
        void enable(){
            p.writeControl(MODE);ps.pump();cs.pump();cs.pump();
            check(cs.isLive()&&!p.ready()&&!c.ready(),"one sided HELLO prepared early");
            c.writeControl(MODE);cs.pump();ps.pump();
            check(p.ready()&&c.ready(),"two way ready");
        }
    }
    private static void words(MultiplayerSerial s, int p,int c){
        check(s.readReceive(0)==p&&s.readReceive(1)==c&&s.readReceive(2)==0xffff&&s.readReceive(3)==0xffff,"round words");
    }
    private static void memory() {
        Pair x=new Pair();x.enable();
        check(!x.cs.startRound(),"child cannot start");
        for(int i=0;i<5;i++){
            int a=0xf012+i,b=0x10ff+i;
            x.p.writeSend(a);x.c.writeSend(b);
            check(x.p.writeControl(MODE|MultiplayerSerial.BUSY)&&x.ps.startRound()&&x.p.busy(),"parent starts");
            check(!x.ps.startRound(),"second start while busy");
            x.p.writeSend(0);
            x.cs.pump();check(x.c.busy(),"child latched");
            x.c.writeSend(0xffff);
            x.ps.pump();check(!x.p.busy()&&x.c.busy(),"commit queued not yet received");
            x.cs.pump();check(!x.c.busy(),"child committed");
            words(x.p,a,b);words(x.c,a,b);
            check(x.p.takeInterrupt()&&x.c.takeInterrupt()&&!x.c.takeInterrupt(),"IRQ once");
        }
        check(x.ps.startRound(),"open round before removal");x.cs.pump();x.pm.open=false;
        x.ps.pump();check(!x.p.busy()&&!x.ps.isLive()&&(x.p.readControl()&MultiplayerSerial.ERROR)!=0,
            "disconnect retires as error");
        x.cs.disconnect();check(!x.c.busy(),"explicit disconnect aborts child");
    }
    private static void closeDuringPoll(){
        for(boolean withCommit:new boolean[]{false,true}){
            Pair x=new Pair();x.enable();
            x.p.writeSend(0x1234);x.c.writeSend(0xabcd);
            check(x.ps.startRound(),"close race transfer starts");
            x.cs.pump();x.ps.pump();
            check(x.c.busy()&&x.cm.inbox.size()==1,"valid COMMIT is queued");
            if(!withCommit)x.cm.inbox.clear();
            x.cm.closeOnPoll=true;x.cs.pump();
            check(!x.cs.isLive()&&!x.c.busy()&&(x.c.readControl()&MultiplayerSerial.ERROR)!=0,
                "known close during poll aborts before guest success, even without a frame");
            words(x.c,0xffff,0xffff);
            check(x.c.takeInterrupt()&&!x.c.takeInterrupt(),"close delivers one error IRQ");
            words(x.p,0x1234,0xabcd); // a round already retired at parent stays retired
        }
    }
    private static void replayedRoundFrames(){
        for(int type=0;type<3;type++){
            Pair x=new Pair();x.enable();
            x.p.writeSend(0x1122);x.c.writeSend(0x3344);
            check(x.ps.startRound(),"first round starts");
            byte[] oldRequest=x.cm.inbox.element().clone();
            x.cs.pump();
            byte[] oldReply=x.pm.inbox.element().clone();
            x.ps.pump();
            byte[] oldCommit=x.cm.inbox.element().clone();
            x.cs.pump();
            words(x.p,0x1122,0x3344);words(x.c,0x1122,0x3344);
            check(x.p.takeInterrupt()&&x.c.takeInterrupt(),"first round's IRQ acknowledged");

            // Same payload words: checking only the word or frame shape
            // cannot distinguish the old valid frame from its successor.
            check(x.ps.startRound(),"second round starts");
            Queue wire=x.cm;
            MultiplayerSession session=x.cs;
            MultiplayerSerial serial=x.c;
            byte[] replay=oldRequest;
            if(type!=0)x.cs.pump();
            if(type==1){wire=x.pm;session=x.ps;serial=x.p;replay=oldReply;}
            if(type==2){x.ps.pump();replay=oldCommit;}
            check(wire.inbox.size()==1,"valid successor already queued");
            wire.inbox.addFirst(replay);
            session.pump();
            check(!session.isLive()&&!serial.ready()&&!serial.busy()&&wire.inbox.size()==1,
                "stale frame retires session without consuming valid successor "+type);
            session.pump();
            check(wire.inbox.size()==1,"terminal session cannot consume later valid frame");
            if(type==0){
                words(serial,0x1122,0x3344);
                check(!serial.takeInterrupt(),"duplicate REQUEST cannot invent a transfer or IRQ while idle");
            }else{
                words(serial,0xffff,0xffff);
                check((serial.readControl()&MultiplayerSerial.ERROR)!=0&&serial.takeInterrupt()&&!serial.takeInterrupt(),
                    "duplicate response/commit aborts pending transfer exactly once");
            }
        }
    }
    private static void reconnect(){
        Pair x=new Pair();x.enable();x.p.writeSend(0x1234);x.c.writeSend(0x4321);
        check(x.ps.startRound(),"original stream");x.cs.pump();x.ps.pump();x.cs.pump();
        Queue y=new Queue(),z=new Queue();y.peer=z;z.peer=y;
        MultiplayerSession p=new MultiplayerSession(x.p,false,y),c=new MultiplayerSession(x.c,true,z);
        p.pump();c.pump();p.pump();
        check(x.p.ready()&&x.c.ready()&&!x.ps.isLive()&&!x.cs.isLive(),"fresh stream owns both ports");
        x.ps.disconnect();x.cs.disconnect();
        check(x.p.ready()&&x.c.ready(),"stale owner cannot detach the new stream");
        x.p.writeSend(0xaabb);x.c.writeSend(0xccdd);
        check(p.startRound(),"round numbers restart on new stream");
        c.pump();p.pump();c.pump();words(x.p,0xaabb,0xccdd);words(x.c,0xaabb,0xccdd);
        try{new MultiplayerSession(x.p,true,y);throw new AssertionError("wrong local role accepted");}
        catch(IllegalArgumentException expected){}
    }
    private static final class FakeClock implements MultiplayerSession.Clock {
        long now;
        public long nowNanos(){return now;}
    }
    private static void deadlines(){
        Queue a=new Queue(),b=new Queue();a.peer=b;b.peer=a;
        MultiplayerSerial parent=new MultiplayerSerial(false),child=new MultiplayerSerial(true);
        FakeClock clock=new FakeClock();
        clock.now=Long.MAX_VALUE-5;
        MultiplayerSession host=new MultiplayerSession(parent,false,a,clock,10,5);
        clock.now+=100;host.pump();check(host.isLive(),"no deadline before selecting multiplayer");
        parent.writeControl(MODE);host.pump();clock.now+=9;host.pump();
        check(host.isLive()&&!parent.ready(),"HELLO still pending");
        clock.now++;host.pump();
        check(!host.isLive()&&!parent.takeInterrupt(),"HELLO timeout does not create a transfer IRQ");

        a=new Queue();b=new Queue();a.peer=b;b.peer=a;
        host=new MultiplayerSession(parent,false,a,clock,10,5);
        MultiplayerSession guest=new MultiplayerSession(child,true,b,clock,10,5);
        child.writeControl(MODE);
        host.pump();guest.pump();host.pump();
        clock.now+=10_000;host.pump();guest.pump();
        check(parent.ready()&&child.ready(),"idle timeout must not kill a ready connection");
        clock.now=Long.MAX_VALUE-2;
        parent.writeSend(0x1111);child.writeSend(0x2222);
        check(host.startRound(),"round with wrap");guest.pump();
        clock.now+=4;guest.pump();
        check(parent.busy()&&child.busy()&&!child.takeInterrupt(),"deadline ahead after wrap");
        clock.now++;host.pump();guest.pump();
        check(!host.isLive()&&!guest.isLive()&&!parent.busy()&&!child.busy(),"valid but delayed frames cannot retire after timeout");
        check((parent.readControl()&MultiplayerSerial.ERROR)!=0&&(child.readControl()&MultiplayerSerial.ERROR)!=0,
            "round timeout releases BUSY and sets error");
        check(parent.takeInterrupt()&&child.takeInterrupt()&&!child.takeInterrupt(),"timeout IRQ exactly once");
        words(parent,0xffff,0xffff);words(child,0xffff,0xffff);
    }
    private static void helloCompatibility(){
        for(boolean child:new boolean[]{false,true}){
            for(int field:new int[]{-1,3,7,9}){
                Queue here=new Queue(),peer=new Queue();here.peer=peer;peer.peer=here;
                MultiplayerSerial port=new MultiplayerSerial(child);
                MultiplayerSession session=new MultiplayerSession(port,child,here);
                byte[] good={1,1,(byte)(child?0:1),0,0,0,0,0,0,0};
                byte[] test=good.clone();
                // Keep framing, version and opposite role valid. Only these
                // HELLO fields vary: reserved byte, round, or payload word.
                if(field>=0)test[field]=1;
                check(peer.offer(test),"early setup frame enters from opposite role");
                session.pump();
                check(!port.ready()&&!port.busy()&&!port.takeInterrupt()&&peer.inbox.isEmpty(),
                    "nothing negotiates before local mode selection");
                if(field<0){
                    check(session.isLive(),"valid early HELLO retained");
                    port.writeControl(MODE);session.pump();
                    check(port.ready()&&peer.inbox.size()==1&&!port.takeInterrupt(),
                        "valid early HELLO becomes ready after explicit mode and one local HELLO");
                    session.disconnect();
                    check(!port.ready()&&!port.takeInterrupt(),"idle teardown does not create IRQ");
                }else{
                    check(!session.isLive(),"malformed HELLO rejected at field "+field);
                    check(peer.offer(good),"valid HELLO available after rejection");
                    port.writeControl(MODE);session.pump();
                    check(!session.isLive()&&!port.ready()&&!port.busy()&&!port.takeInterrupt()&&
                        here.inbox.size()==1&&peer.inbox.isEmpty(),"corrected HELLO cannot revive rejected setup");
                }
            }
        }
    }
    private static void invalid(){
        for(boolean bothChild:new boolean[]{false,true}){
            Queue a=new Queue(),b=new Queue();a.peer=b;b.peer=a;
            MultiplayerSerial as=new MultiplayerSerial(bothChild),bs=new MultiplayerSerial(bothChild);
            MultiplayerSession aa=new MultiplayerSession(as,bothChild,a),bb=new MultiplayerSession(bs,bothChild,b);
            as.writeControl(MODE);bs.writeControl(MODE);aa.pump();bb.pump();aa.pump();
            check(!aa.isLive()&&!bb.isLive()&&!as.ready()&&!bs.ready(),"same-role peers rejected");
        }
        for(int kind=0;kind<7;kind++){
            Pair x=new Pair();x.enable();check(x.ps.startRound(),"test open round");
            byte[] f=x.cm.inbox.removeFirst();
            if(kind==0)f=new byte[9];
            if(kind==1)f[0]=2;
            if(kind==2)f[2]=1;
            if(kind==3)f[3]=1;
            if(kind==4)f[7]=2;
            if(kind==5)f[1]=3;
            if(kind==6)f[7]=0;
            x.cm.inbox.add(f);x.cs.pump();
            check(!x.cs.isLive()&&!x.c.busy(),"reject malformed frame "+kind);
        }
        Pair x=new Pair();x.enable();x.ps.startRound();x.cs.pump();x.ps.pump();
        byte[] commit=x.cm.inbox.remove();commit[9]^=1;x.cm.inbox.offer(commit);x.cs.pump();
        check(!x.cs.isLive()&&!x.c.busy()&&(x.c.readControl()&MultiplayerSerial.ERROR)!=0,"bad commit aborts");
    }
    private static void await(BooleanSupplier tested, MultiplayerSession... sessions) throws Exception {
        final long limit=System.nanoTime()+TimeUnit.SECONDS.toNanos(4);
        while(!tested.getAsBoolean()){
            for(MultiplayerSession s:sessions)s.pump();
            if(System.nanoTime()-limit>=0)throw new AssertionError("session worker timed out");
            Thread.sleep(1);
        }
    }
    private static void tcp() throws Exception {
        InetAddress localhost=InetAddress.getByName("127.0.0.1");
        try(TcpLink.Listener listener=TcpLink.listen(localhost,0);
            LinkMailbox parent=new LinkMailbox(TcpLink.connect(localhost,listener.port(),2000));
            LinkMailbox child=new LinkMailbox(listener.accept())){
            MultiplayerSerial p=new MultiplayerSerial(false),c=new MultiplayerSerial(true);
            MultiplayerSession ps=new MultiplayerSession(p,false,parent),cs=new MultiplayerSession(c,true,child);
            p.writeControl(MODE);c.writeControl(MODE);
            await(()->p.ready()&&c.ready(),ps,cs);
            for(int i=0;i<20;i++){
                int a=i^0xb7a1,b=0x1234+i;
                p.writeSend(a);c.writeSend(b);check(ps.startRound(),"TCP round");
                await(()->!p.busy()&&!c.busy()&&c.readReceive(0)==a,ps,cs);
                words(p,a,b);words(c,a,b);
            }
            check(ps.startRound(),"TCP interruption");
            child.close();await(()->!ps.isLive(),ps);
            check(!p.busy()&&(p.readControl()&MultiplayerSerial.ERROR)!=0,"TCP loss abort");
        }
    }
    public static void main(String[] args) throws Exception{
        memory();replayedRoundFrames();closeDuringPoll();helloCompatibility();invalid();reconnect();deadlines();tcp();
        System.out.println("PASS 5 local rounds, 8 rejected frames, 3 stale valid frames, 8 HELLO shape/setup cases, 20 TCP worker rounds, reconnect ownership, deadlines and abort on disconnect");
    }
}
