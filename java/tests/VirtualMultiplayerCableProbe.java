package com.gba2apk.game;

import static com.gba2apk.game.VirtualMultiplayerCable.Transport.*;
import static com.gba2apk.game.VirtualMultiplayerCable.Admission.*;

public final class VirtualMultiplayerCableProbe {
    private static final int MODE=MultiplayerSerial.MODE|MultiplayerSerial.IRQ;
    private static void check(boolean v,String m){if(!v)throw new AssertionError(m);}
    private static void tick(VirtualMultiplayerCable cable,MultiplayerSession p,MultiplayerSession c,int count){
        for(int i=0;i<count;i++){cable.tick();p.pump();c.pump();}
    }
    private static void words(MultiplayerSerial s,int p,int c){
        check(s.readReceive(0)==p&&s.readReceive(1)==c,"received words");
    }
    private static void admission(){
        VirtualMultiplayerCable.Device d=new VirtualMultiplayerCable.Device();
        check(d.admit(BLUETOOTH)==PERMISSION&&d.admit(USB_IP)==PERMISSION,"permission");
        d.permitted=true;
        check(d.admit(BLUETOOTH)==PAIRING,"unpaired");
        check(d.admit(USB_IP)==USB_NETWORK,"USB cable alone insufficient");
        d.usbNetwork=true;
        check(d.admit(USB_IP)==USB_ADDRESS,"no local address");
        d.usbAddress=true;
        check(d.admit(USB_IP)==READY&&d.admit(BLUETOOTH)==PAIRING,"no USB-to-radio fallback");
        d.paired=true;
        check(d.admit(BLUETOOTH)==READY,"paired");
        VirtualMultiplayerCable.Device denied=new VirtualMultiplayerCable.Device();
        try{new VirtualMultiplayerCable(BLUETOOTH,d,denied,1,1);throw new AssertionError("peer denied");}
        catch(IllegalStateException expected){}
    }
    private static void exercise(VirtualMultiplayerCable.Transport transport){
        VirtualMultiplayerCable.Device d=new VirtualMultiplayerCable.Device();
        d.permitted=d.paired=d.usbNetwork=d.usbAddress=true;
        VirtualMultiplayerCable cable=new VirtualMultiplayerCable(transport,d,d,4,3);
        MultiplayerSerial p=new MultiplayerSerial(false),c=new MultiplayerSerial(true);
        MultiplayerSession ps=new MultiplayerSession(p,false,cable.parent),cs=new MultiplayerSession(c,true,cable.child);
        p.writeControl(MODE);c.writeControl(MODE);ps.pump();cs.pump();
        tick(cable,ps,cs,3);
        check(cable.child.partialBytes()==0&&!p.ready()&&!c.ready(),"latency");
        tick(cable,ps,cs,6);
        check(p.ready()&&c.ready(),"fragmented HELLO");
        p.writeSend(0x1357);c.writeSend(0x2468);
        check(p.writeControl(MODE|MultiplayerSerial.BUSY)&&ps.startRound(),"start");
        tick(cable,ps,cs,4);
        check(p.busy()&&!c.busy()&&cable.child.partialBytes()==3,"partial frame invisible");
        tick(cable,ps,cs,30);
        words(p,0x1357,0x2468);words(c,0x1357,0x2468);
        check(p.takeInterrupt()&&c.takeInterrupt()&&!p.takeInterrupt()&&!c.takeInterrupt(),"completion IRQ");
        check(ps.startRound(),"new round");
        tick(cable,ps,cs,13);
        check(p.busy()&&c.busy()&&cable.parent.partialBytes()>0,"mid-reply");
        cable.cut();ps.pump();cs.pump();
        check(!p.ready()&&!c.ready()&&!p.busy()&&!c.busy(),"cut retires both");
        check((p.readControl()&MultiplayerSerial.ERROR)!=0&&(c.readControl()&MultiplayerSerial.ERROR)!=0,"cut error");
        check(p.takeInterrupt()&&c.takeInterrupt(),"cut IRQ");
        words(p,0xffff,0xffff);words(c,0xffff,0xffff);
        VirtualMultiplayerCable fresh=new VirtualMultiplayerCable(transport,d,d,1,16);
        MultiplayerSession p2=new MultiplayerSession(p,false,fresh.parent),c2=new MultiplayerSession(c,true,fresh.child);
        p2.pump();c2.pump();tick(fresh,p2,c2,1);
        ps.pump();cs.disconnect();
        check(p.ready()&&c.ready()&&!ps.isLive()&&!cs.isLive(),"only new connection owns state");
        p.writeSend(0x9876);c.writeSend(0xabcd);
        check(p2.startRound(),"round after reconnect");
        tick(fresh,p2,c2,3);
        words(p,0x9876,0xabcd);words(c,0x9876,0xabcd);
    }
    private static void quickModeExit(VirtualMultiplayerCable.Transport transport,boolean viaRcnt){
        VirtualMultiplayerCable.Device d=new VirtualMultiplayerCable.Device();
        d.permitted=d.paired=d.usbNetwork=d.usbAddress=true;
        VirtualMultiplayerCable cable=new VirtualMultiplayerCable(transport,d,d,1,16);
        MultiplayerSerial p=new MultiplayerSerial(false),c=new MultiplayerSerial(true);
        MultiplayerSession ps=new MultiplayerSession(p,false,cable.parent),cs=new MultiplayerSession(c,true,cable.child);
        p.writeControl(MODE);c.writeControl(MODE);ps.pump();cs.pump();tick(cable,ps,cs,2);
        check(p.ready()&&c.ready(),"initial epoch negotiated");
        // Same owner block crosses out and back without polling the session.
        if(viaRcnt){p.writeRcnt(0x8000);p.writeRcnt(0);}
        else{p.writeControl(0x1000);p.writeControl(MODE);}
        if(!viaRcnt)check(!ps.startRound(),"old HELLO cannot authorize a new round across mode re-entry");
        else check(!p.ready(),"mode re-entry does not resurrect READY before polling");
        ps.pump();check(!ps.isLive()&&!p.ready()&&!p.takeInterrupt(),"idle exit ends local session without IRQ");
        cable.cut();cs.pump();check(!cs.isLive()&&!c.takeInterrupt(),"peer observes old transport discarded");
        VirtualMultiplayerCable fresh=new VirtualMultiplayerCable(transport,d,d,1,16);
        MultiplayerSession p2=new MultiplayerSession(p,false,fresh.parent),c2=new MultiplayerSession(c,true,fresh.child);
        p2.pump();c2.pump();tick(fresh,p2,c2,2);
        check(p.ready()&&c.ready(),"new epoch negotiates");
        p.writeSend(0x5566);c.writeSend(0x7788);check(p2.startRound(),"new session can exchange data");
        tick(fresh,p2,c2,3);words(p,0x5566,0x7788);words(c,0x5566,0x7788);
    }
    private static void cutCommitThenSwitch(){
        VirtualMultiplayerCable.Device d=new VirtualMultiplayerCable.Device();
        d.permitted=d.paired=d.usbNetwork=d.usbAddress=true;
        VirtualMultiplayerCable radio=new VirtualMultiplayerCable(BLUETOOTH,d,d,1,2);
        MultiplayerSerial p=new MultiplayerSerial(false),c=new MultiplayerSerial(true);
        MultiplayerSession ps=new MultiplayerSession(p,false,radio.parent),cs=new MultiplayerSession(c,true,radio.child);
        p.writeControl(MODE);c.writeControl(MODE);ps.pump();cs.pump();
        tick(radio,ps,cs,8);
        check(p.ready()&&c.ready(),"initial virtual radio ready");
        p.writeSend(0x1379);c.writeSend(0xabcd);
        check(ps.startRound(),"start round before COMMIT cut");
        for(int i=0;i<20&&p.busy();i++)tick(radio,ps,cs,1);
        check(!p.busy()&&c.busy(),"parent retired but child awaits COMMIT");
        words(p,0x1379,0xabcd);words(c,0xffff,0xffff);
        check(p.takeInterrupt()&&!p.takeInterrupt()&&!c.takeInterrupt(),"parent success IRQ exactly once");
        tick(radio,ps,cs,1);
        check(c.busy()&&radio.child.partialBytes()==2,"COMMIT partially received, not published");
        radio.cut();ps.pump();cs.pump();
        check(!ps.isLive()&&!cs.isLive()&&!p.ready()&&!c.ready()&&!c.busy(),"both old sessions detach");
        words(p,0x1379,0xabcd);words(c,0xffff,0xffff);
        check((p.readControl()&MultiplayerSerial.ERROR)==0&&!p.takeInterrupt(),"completed parent not rolled back");
        check((c.readControl()&MultiplayerSerial.ERROR)!=0&&c.takeInterrupt()&&!c.takeInterrupt(),
            "child abort IRQ exactly once");

        d.paired=false; // no Bluetooth reconnection fallback
        VirtualMultiplayerCable wired=new VirtualMultiplayerCable(USB_IP,d,d,1,16);
        MultiplayerSession host=new MultiplayerSession(p,false,wired.parent),guest=new MultiplayerSession(c,true,wired.child);
        host.pump();guest.pump();tick(wired,host,guest,1);
        check(p.ready()&&c.ready(),"explicit USB reconnect ready");
        ps.disconnect();cs.pump();tick(radio,ps,cs,4);
        p.writeSend(0x4321);c.writeSend(0x7654);
        check(host.startRound(),"fresh epoch admits round one");
        tick(wired,host,guest,3);
        words(p,0x4321,0x7654);words(c,0x4321,0x7654);
        check(p.takeInterrupt()&&c.takeInterrupt()&&!p.takeInterrupt()&&!c.takeInterrupt(),"fresh completion IRQs");
    }
    private static void sendLatchAtRequestBoundary(VirtualMultiplayerCable.Transport transport,boolean before){
        VirtualMultiplayerCable.Device d=new VirtualMultiplayerCable.Device();
        d.permitted=d.paired=d.usbNetwork=d.usbAddress=true;
        VirtualMultiplayerCable wire=new VirtualMultiplayerCable(transport,d,d,1,3);
        MultiplayerSerial p=new MultiplayerSerial(false),c=new MultiplayerSerial(true);
        MultiplayerSession ps=new MultiplayerSession(p,false,wire.parent),cs=new MultiplayerSession(c,true,wire.child);
        p.writeControl(MODE);c.writeControl(MODE);ps.pump();cs.pump();tick(wire,ps,cs,6);
        check(p.ready()&&c.ready(),"both receive complete HELLO");
        p.writeSend(0x1020);c.writeSend(0x3040);
        check(ps.startRound(),"latch parent at local START");
        p.writeSend(0x5060);
        tick(wire,ps,cs,5);
        check(wire.child.partialBytes()==15&&!c.busy()&&p.busy()&&!c.takeInterrupt()&&!p.takeInterrupt(),
            "partial REQUEST is not an SIO event");
        if(before)c.writeSend(0x7080);
        tick(wire,ps,cs,1);
        check(c.busy()&&p.busy()&&!c.takeInterrupt()&&!p.takeInterrupt(),"last byte latches child but does not complete");
        if(!before)c.writeSend(0x7080);
        tick(wire,ps,cs,12);
        words(p,0x1020,before?0x7080:0x3040);words(c,0x1020,before?0x7080:0x3040);
        check(p.takeInterrupt()&&c.takeInterrupt()&&!p.takeInterrupt()&&!c.takeInterrupt(),"first round exactly once");
        check(ps.startRound(),"next START consumes retained SEND");
        tick(wire,ps,cs,18);
        words(p,0x5060,0x7080);words(c,0x5060,0x7080);
        check(p.takeInterrupt()&&c.takeInterrupt()&&!p.takeInterrupt()&&!c.takeInterrupt(),"second round exactly once");
    }
    private static void receivePressure(VirtualMultiplayerCable.Transport transport){
        VirtualMultiplayerCable.Device d=new VirtualMultiplayerCable.Device();
        d.permitted=d.paired=d.usbNetwork=d.usbAddress=true;
        VirtualMultiplayerCable cable=new VirtualMultiplayerCable(transport,d,d,1,16);
        MultiplayerSerial p=new MultiplayerSerial(false),c=new MultiplayerSerial(true);
        MultiplayerSession ps=new MultiplayerSession(p,false,cable.parent),cs=new MultiplayerSession(c,true,cable.child);
        p.writeControl(MODE);c.writeControl(MODE);ps.pump();cs.pump();tick(cable,ps,cs,2);
        p.writeSend(0x7337);c.writeSend(0x8844);
        check(ps.startRound(),"round before receive pressure");
        cable.tick();cs.pump();
        check(p.busy()&&c.busy()&&!p.takeInterrupt()&&!c.takeInterrupt(),"both endpoints waiting, reply queued");
        // Own-wire sender queue refuses its newest item at capacity. A
        // paused reader can separately fill the remote receiver over time.
        for(int i=0;i<31;i++)check(cable.child.offer(new byte[]{(byte)i}),"fill beside reply "+i);
        check(!cable.child.offer(new byte[]{99})&&cable.parent.isOpen(),"sender capacity is nonblocking");
        for(int i=0;i<32;i++)cable.tick(); // deliberately do not drain parent
        check(cable.parent.isOpen()&&cable.child.isOpen(),"exact receiver capacity does not close");
        check(cable.child.offer(new byte[]{99}),"sender has space again");
        cable.tick();
        check(!cable.parent.isOpen()&&!cable.child.isOpen()&&cable.parent.poll()==null&&cable.child.poll()==null,
            "receive pressure cuts both directions and discards even the previously valid reply");
        ps.pump();cs.pump();
        for(MultiplayerSerial port:new MultiplayerSerial[]{p,c}){
            check(!port.busy()&&!port.ready()&&(port.readControl()&MultiplayerSerial.ERROR)!=0,
                "outstanding transfer ends as error");
            words(port,0xffff,0xffff);
            check(port.takeInterrupt()&&!port.takeInterrupt(),"one failure IRQ");
        }
        check(!cable.parent.offer(new byte[]{5})&&!cable.child.offer(new byte[]{5}),"old transport remains closed");

        VirtualMultiplayerCable next=new VirtualMultiplayerCable(transport,d,d,1,16);
        MultiplayerSession p2=new MultiplayerSession(p,false,next.parent),c2=new MultiplayerSession(c,true,next.child);
        p2.pump();c2.pump();tick(next,p2,c2,2);
        p.writeSend(0x1337);c.writeSend(0x2424);
        check(p2.startRound(),"explicit fresh connection after pressure");
        tick(next,p2,c2,3);words(p,0x1337,0x2424);words(c,0x1337,0x2424);
        check(p.takeInterrupt()&&c.takeInterrupt()&&!p.takeInterrupt()&&!c.takeInterrupt(),"fresh completion only");
    }
    private static void ordering(){
        VirtualMultiplayerCable.Device d=new VirtualMultiplayerCable.Device();
        d.permitted=d.paired=true;
        VirtualMultiplayerCable cable=new VirtualMultiplayerCable(BLUETOOTH,d,d,2,2);
        check(cable.parent.offer(new byte[]{1})&&cable.parent.offer(new byte[]{2}),"queue frames");
        for(int i=0;i<15;i++)cable.tick();
        check(cable.child.poll()[0]==1&&cable.child.poll()[0]==2&&cable.child.poll()==null,"FIFO frames");
    }
    private static void incompatibleHello(VirtualMultiplayerCable.Transport transport,boolean localChild){
        VirtualMultiplayerCable.Device d=new VirtualMultiplayerCable.Device();
        d.permitted=d.paired=d.usbNetwork=d.usbAddress=true;
        VirtualMultiplayerCable cable=new VirtualMultiplayerCable(transport,d,d,1,16);
        MultiplayerSerial parent=new MultiplayerSerial(false),child=new MultiplayerSerial(true);
        MultiplayerSerial local=localChild?child:parent;
        VirtualMultiplayerCable.Port own=localChild?cable.child:cable.parent;
        VirtualMultiplayerCable.Port other=localChild?cable.parent:cable.child;
        MultiplayerSession rejected=new MultiplayerSession(local,localChild,own);
        local.writeControl(MODE);rejected.pump();
        check(rejected.isLive()&&!local.ready(),"await selected protocol");
        // Well-formed transport frame and HELLO payload, correct opposite
        // role, unsupported protocol version. A v1 HELLO immediately
        // behind it must not resurrect or downgrade the failed session.
        byte role=(byte)(localChild?0:1);
        check(other.offer(new byte[]{2,1,role,0,0,0,0,0,0,0}),"queue unsupported HELLO");
        check(other.offer(new byte[]{1,1,role,0,0,0,0,0,0,0}),"queue later valid HELLO");
        cable.tick();cable.tick();rejected.pump();rejected.pump();
        check(!rejected.isLive()&&!local.ready()&&!local.busy()&&cable.parent.isOpen(),"reject protocol before opening a round");
        check(!rejected.startRound()&&!local.takeInterrupt(),"no transfer or IRQ on incompatible HELLO");
        words(local,0xffff,0xffff);
        cable.cut();

        VirtualMultiplayerCable replacement=new VirtualMultiplayerCable(transport,d,d,1,16);
        MultiplayerSession ps=new MultiplayerSession(parent,false,replacement.parent);
        MultiplayerSession cs=new MultiplayerSession(child,true,replacement.child);
        parent.writeControl(MODE);child.writeControl(MODE);
        ps.pump();cs.pump();tick(replacement,ps,cs,1);
        rejected.disconnect();
        check(parent.ready()&&child.ready(),"new compatible pair ready after explicit reconnect");
        parent.writeSend(0x176a);child.writeSend(0xb415);
        check(ps.startRound(),"fresh first round");
        tick(replacement,ps,cs,3);
        words(parent,0x176a,0xb415);words(child,0x176a,0xb415);
        check(parent.takeInterrupt()&&child.takeInterrupt()&&!parent.takeInterrupt()&&!child.takeInterrupt(),
            "only compatible transfer signals completion");
    }
    public static void main(String[] args){
        admission();receivePressure(BLUETOOTH);receivePressure(USB_IP);quickModeExit(BLUETOOTH,false);quickModeExit(USB_IP,true);ordering();
        exercise(BLUETOOTH);exercise(USB_IP);cutCommitThenSwitch();
        for(VirtualMultiplayerCable.Transport transport:new VirtualMultiplayerCable.Transport[]{BLUETOOTH,USB_IP}){
            incompatibleHello(transport,false);incompatibleHello(transport,true);
            sendLatchAtRequestBoundary(transport,true);sendLatchAtRequestBoundary(transport,false);
        }
        System.out.println("PASS virtual Bluetooth/USB admission, latency, ordered framing, mid-reply/COMMIT cuts, IRQ, incompatible HELLO, receive pressure, SEND latch timing, and reconnection");
    }
}
