package com.gitsnup.mgbaandroid;

import java.net.InetAddress;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.SecureRandom;
import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.TimeUnit;
import static com.gitsnup.mgbaandroid.DirectLinkHostTest.*;
import static com.gitsnup.mgbaandroid.RecoveryNativeHoldout.*;

/**
 * Each worker owns one native emulator, one recovery window, its own clock
 * and its own wire. Only loopback invitation metadata is file-rendezvoused.
 */
public final class RecoveryProcessHoldout {
    private static final class Side implements AutoCloseable {
        final DirectLanWire serial;
        final DirectLanTls.AuthorizedStream control;
        final long nonce;
        private Side(DirectLanWire serial,DirectLanTls.AuthorizedStream control,long nonce){
            this.serial=serial;this.control=control;this.nonce=nonce;
        }
        static Side host(Path rendezvous,String key,long nonce)throws Exception{
            FixtureIdentity identity=loadFixtureIdentity(key);
            InetAddress local=InetAddress.getLoopbackAddress();
            try(DirectLanTls.Host cable=new DirectLanTls.Host(local,identity.managers.getKeyManagers(),identity.certificate,true);
                DirectLanTls.Host witnesses=new DirectLanTls.Host(local,identity.managers.getKeyManagers(),identity.certificate,true)){
                Path tmp=Files.createTempFile(rendezvous.getParent(),"invite-",".tmp");
                Files.write(tmp,Arrays.asList(cable.invite.encode(),witnesses.invite.encode(),Long.toString(nonce)),
                            StandardCharsets.US_ASCII);
                Files.move(tmp,rendezvous,StandardCopyOption.ATOMIC_MOVE);
                DirectLanWire wire=new DirectLanWire(cable.acceptChannel(()->true));
                try{return new Side(wire,witnesses.acceptChannel(()->true),nonce);}
                catch(Exception failure){wire.close();throw failure;}
            }
        }
        static Side guest(Path rendezvous)throws Exception{
            long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(8);
            while(!Files.exists(rendezvous)&&System.nanoTime()<until)Thread.sleep(10);
            List<String> in=Files.readAllLines(rendezvous,StandardCharsets.US_ASCII);
            check(in.size()==3,"exact ephemeral rendezvous");
            DirectLanWire wire=new DirectLanWire(DirectLanTls.joinChannel(DirectLanTls.parse(in.get(0),true)));
            try{
                return new Side(wire,DirectLanTls.joinChannel(DirectLanTls.parse(in.get(1),true)),Long.parseLong(in.get(2)));
            }catch(Exception failure){wire.close();throw failure;}
        }
        public void close()throws Exception{serial.close();control.close();}
    }
    private static long since(long start){return TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-start);}
    private static final class FirstPacketCounter implements DirectLinkOwner.Channel {
        private final DirectLanChannel delegate;
        int sendCalls,pollCalls;
        FirstPacketCounter(DirectLanWire wire){delegate=new DirectLanChannel(wire);}
        public boolean send(DirectLinkOwner.Packet p){sendCalls++;return delegate.send(p);}
        public DirectLinkOwner.Packet poll(){pollCalls++;return delegate.poll();}
        public boolean isClosed(){return delegate.isClosed();}
        public void close(){delegate.close();}
    }
    private static void cutBeforeFirstPacket(Side fresh,DirectLinkOwner owner,long core,int role,int[] pixels,
            int revokeRole,long delayMs,long nonce,long nativeEpoch,long boundary,long frozen,
            SafeRecoveryWindow admission,long now,String session,String peer)throws Exception{
        FirstPacketCounter channel=new FirstPacketCounter(fresh.serial);
        boolean revokes=role==revokeRole;
        if(!revokes)check(owner.start(core,role,channel),"one owner locally binds before transport failure");
        check(cycles(core)==frozen&&channel.sendCalls==0&&channel.pollCalls==0,
              "no serial send, poll or core work before the guarded handoff");
        check(witness(fresh.control,role,4,revokes?0:2,nonce,nativeEpoch,boundary)==(revokes?2:0),
              "held peer bind and unbound revoker are synchronized only in the lab");
        if(revokes){
            // Inject the bounded tail delay after both accepted the fresh
            // lease, before this side can hand the new channel to its owner.
            Thread.sleep(delayMs);
            check(!channel.isClosed()&&cycles(core)==frozen,"revocation is not a preexisting transport failure");
            channel.close();
            check(!owner.start(core,role,channel)&&!owner.running(),"revoked endpoint cannot be bound");
        }else{
            long waitStart=System.nanoTime();
            while(!channel.isClosed()&&since(waitStart)<2500)Thread.sleep(5);
            check(channel.isClosed(),"other process actually observed peer EOF");
            check(owner.render(core,0,pixels,now)==DirectLinkOwner.SOLO&&!owner.running(),
                  "attached owner retires at EOF before its first packet");
        }
        check(witness(fresh.control,role,5,0,nonce,nativeEpoch,boundary)==0,
              "both processes acknowledge revocation without using the cable");
        check(cycles(core)==frozen&&stat(core,2)==4&&stat(core,6)==15&&stat(core,1)==1&&stat(core,4)==0&&
              read(core,0x0e000008,1)==(role==0?0x62:0xae)&&channel.sendCalls==0&&channel.pollCalls==0,
              "revocation preserves all old IRQs/SRAM, with no replay or first packet");
        check(admission.fresh(now,2,boundary,session,peer,true,true,true,true)==SafeRecoveryWindow.Result.REFUSED,
              "late agreement replay cannot reacquire a retired lease");
    }
    private static final class FirstModeChannel implements DirectLinkOwner.Channel {
        private final DirectLanChannel actual;
        private final boolean sendingFirst;
        private DirectLinkOwner.Packet queued,heldReply;
        int transmitted,decoded,ownerReceipts;
        FirstModeChannel(DirectLanWire wire,boolean sendingFirst){
            this.actual=new DirectLanChannel(wire);this.sendingFirst=sendingFirst;
        }
        private void firstMode(DirectLinkOwner.Packet p){
            check(p.valid()&&p.kind==DirectLinkOwner.MODE&&p.epoch==1&&p.word==0,
                  "expected exactly the first MODE off packet of the new serial owner");
        }
        public boolean send(DirectLinkOwner.Packet p){
            firstMode(p);
            if(sendingFirst){
                check(transmitted==0,"no second early serial packet");
                if(!actual.send(p))return false;
                transmitted++;return true;
            }
            // Test-only TX hold: retain the response without putting it on
            // the wire. It is then discarded on the injected cut.
            check(heldReply==null,"exactly one reply attempted");
            heldReply=p;return true;
        }
        void decodeFirst()throws Exception{
            check(!sendingFirst&&decoded==0,"fresh receiver only");
            long began=System.nanoTime();
            while(since(began)<2200){
                queued=actual.poll();
                if(queued!=null){firstMode(queued);decoded++;return;}
                if(actual.isClosed())break;
                Thread.sleep(5);
            }
            throw new AssertionError("first MODE did not arrive on the actual authenticated TLS wire");
        }
        public DirectLinkOwner.Packet poll(){
            if(queued!=null){
                DirectLinkOwner.Packet p=queued;queued=null;ownerReceipts++;return p;
            }
            check(actual.poll()==null,"unexpected second serial packet");
            return null;
        }
        public boolean isClosed(){return actual.isClosed();}
        public void close(){queued=null;heldReply=null;actual.close();}
    }
    private static void cutAtFirstMode(Side fresh,DirectLinkOwner owner,long core,int role,int[] pixels,
            boolean observe,long nonce,long nativeEpoch,long boundary,long frozen,
            SafeRecoveryWindow admission,long now,String session,String peer)throws Exception{
        // Exercise opposite transmit directions in the two cut placements.
        boolean sender=role==(observe?1:0);
        FirstModeChannel channel=new FirstModeChannel(fresh.serial,sender);
        check(owner.start(core,role,channel)&&cycles(core)==frozen,"both owners bind a new clean cable");
        check(witness(fresh.control,role,4,2,nonce,nativeEpoch,boundary)==2,"both bound before the first MODE");
        if(sender){
            check(owner.render(core,0,pixels,now)!=DirectLinkOwner.SOLO&&channel.transmitted==1&&
                  channel.ownerReceipts==0&&cycles(core)>frozen,"only one early MODE transmitted");
        }
        check(witness(fresh.control,role,5,sender?1:0,nonce,nativeEpoch,boundary)==(sender?0:1),
              "sender has attempted exactly one MODE, receiver has not run");
        if(!sender){
            channel.decodeFirst();
            check(channel.ownerReceipts==0&&cycles(core)==frozen,"TLS receipt is earlier than native owner receipt");
            if(observe){
                check(owner.render(core,0,pixels,now)!=DirectLinkOwner.SOLO&&channel.ownerReceipts==1&&
                      channel.heldReply!=null&&channel.transmitted==0&&cycles(core)>frozen,
                      "owner actually consumed first MODE while its own reply remained held");
            }else{
                check(channel.queued!=null&&channel.heldReply==null,"packet decoded but still pending owner");
            }
        }
        long last=cycles(core);
        int lastGuestFrames=stat(core,5);
        check(witness(fresh.control,role,6,sender?0:(observe?2:1),nonce,nativeEpoch,boundary)==
              (sender?(observe?2:1):0),"bound cut at exact receipt point");
        if(!sender)channel.close();
        else{
            long began=System.nanoTime();
            while(!channel.isClosed()&&since(began)<2500)Thread.sleep(5);
            check(channel.isClosed(),"first sender observes real peer EOF");
        }
        check(owner.render(core,0,pixels,now)==DirectLinkOwner.SOLO&&!owner.running()&&!owner.start(core,role,channel),
              "cut detaches and closed channel cannot rebind");
        check(cycles(core)==last&&stat(core,5)==lastGuestFrames&&stat(core,2)==4&&stat(core,6)==15&&stat(core,1)==1&&
              stat(core,4)==0&&read(core,0x0e000008,1)==(role==0?0x62:0xae)&&
              channel.transmitted==(sender?1:0)&&channel.decoded==(sender?0:1)&&
              channel.ownerReceipts==(!sender&&observe?1:0)&&channel.queued==null&&channel.heldReply==null,
              "preserve actual local progress and four original IRQs, discard transient MODE/reply");
        check(admission.fresh(now,2,boundary,session,peer,true,true,true,true)==SafeRecoveryWindow.Result.REFUSED,
              "the old seal no longer authorizes replay after first traffic");
        check(witness(fresh.control,role,7,0,nonce,nativeEpoch,boundary)==0,"both retired the raced session");
    }
    private static final class FirstDataChannel implements DirectLinkOwner.Channel {
        private final DirectLanChannel actual;
        private final int role;
        private final boolean holdAnswer;
        int sentOffer,receivedOffer,receivedAnswer,heldCount,transmittedAnswer;
        DirectLinkOwner.Packet heldAnswer;
        FirstDataChannel(DirectLanWire wire,int role,boolean holdAnswer){
            actual=new DirectLanChannel(wire);this.role=role;this.holdAnswer=holdAnswer;
        }
        private void first(DirectLinkOwner.Packet packet,int kind,int word){
            check(packet.kind==kind&&packet.epoch==1&&packet.round==1&&packet.baud==0&&packet.word==word,
                  "expected first native word of the new cable, distinct from old data");
        }
        public boolean send(DirectLinkOwner.Packet p){
            if(p.kind==DirectLinkOwner.MODE)return actual.send(p);
            if(role==0){
                first(p,DirectLinkOwner.OFFER,0x7210);
                check(sentOffer++==0,"no second or replayed OFFER");
                return actual.send(p);
            }
            first(p,DirectLinkOwner.ANSWER,0x9110);
            if(!holdAnswer){
                check(transmittedAnswer++==0,"only first native ANSWER forwarded");
                return actual.send(p);
            }
            check(heldCount++==0&&heldAnswer==null,"hold exactly one real guest ANSWER");
            // Simulate an async queue which accepted the ANSWER and was
            // then discarded before transmitting it. Not a native ACK.
            heldAnswer=p;return true;
        }
        public DirectLinkOwner.Packet poll(){
            DirectLinkOwner.Packet p=actual.poll();
            if(p!=null&&p.kind==DirectLinkOwner.OFFER){
                check(role==1&&receivedOffer++==0,"one real receiver OFFER");
                first(p,DirectLinkOwner.OFFER,0x7210);
            }else if(p!=null&&p.kind==DirectLinkOwner.ANSWER){
                check(role==0&&receivedAnswer++==0,"one actual receiver ANSWER");
                first(p,DirectLinkOwner.ANSWER,0x9110);
            }
            return p;
        }
        public boolean isClosed(){return actual.isClosed();}
        public void close(){heldAnswer=null;actual.close();}
    }
    private static void cutAfterFirstData(Side fresh,DirectLinkOwner owner,long core,int role,int[] pixels,
            long nonce,long nativeEpoch,long boundary,long frozen,SafeRecoveryWindow admission,
            long now,String session,String peer)throws Exception{
        FirstDataChannel channel=new FirstDataChannel(fresh.serial,role,true);
        check(owner.start(core,role,channel)&&cycles(core)==frozen,"both bind the fresh cable");
        check(witness(fresh.control,role,4,2,nonce,nativeEpoch,boundary)==2,"start new secondary session");
        int frame=DirectLinkOwner.PENDING;
        long began=System.nanoTime();
        boolean reached=false;
        while(since(began)<8000){
            frame=owner.render(core,0,pixels,since(began));
            check(frame!=DirectLinkOwner.SOLO&&stat(core,4)==0,"cable stays alive until first word");
            if(role==0?channel.sentOffer==1:stat(core,2)==5){reached=true;break;}
            Thread.sleep(frame>=0?15:1);
        }
        check(reached&&cycles(core)>frozen,"fresh data exercised actual native core");
        int count=role==0?4:5,seen=role==0?15:31,batteryByte=role==0?0x03:0x10;
        if(role==0){
            check(frame==DirectLinkOwner.PENDING&&DirectLinkNative.transfer(core)==1&&channel.sentOffer==1&&
                  channel.receivedAnswer==0,"sender waits for confirmation of the first native word");
        }else{
            check(channel.receivedOffer==1&&channel.heldAnswer!=null&&channel.heldCount==1,
                  "receiver got real TLS OFFER and produced an ANSWER held off the wire");
        }
        check(stat(core,2)==count&&stat(core,6)==seen&&read(core,0x0e00000c,1)==batteryByte,
              "guest fixture observed the exact intended word/IRQ only where delivered");
        long last=cycles(core);
        boolean pending=DirectLinkNative.transfer(core)!=0||channel.heldAnswer!=null;
        long peerCount=witness(fresh.control,role,5,count,nonce,nativeEpoch,boundary);
        check(peerCount==(role==0?5:4)&&pending,
              "independent observations at the interrupted first word are intentionally unequal");
        if(role==0)channel.close();
        else{
            began=System.nanoTime();
            while(!channel.isClosed()&&since(began)<2500)Thread.sleep(5);
            check(channel.isClosed(),"guest observes actual EOF after first receipt");
        }
        check(owner.render(core,0,pixels,now)==DirectLinkOwner.SOLO&&!owner.running()&&
              !owner.start(core,role,channel),"both retire and cannot rebind this cable");
        check(cycles(core)==last&&stat(core,2)==count&&stat(core,6)==seen&&stat(core,1)==1&&stat(core,4)==0&&
              read(core,0x0e00000c,1)==batteryByte&&read(core,0x0e000008,1)==(role==0?0x62:0xae)&&
              channel.receivedAnswer==0&&channel.heldAnswer==null,"retire does not replay, roll back, or invent IRQs");
        check(admission.fresh(now,2,boundary,session,peer,true,true,true,true)==SafeRecoveryWindow.Result.REFUSED&&
              SafeRecoveryWindow.open(2,count,now,5000,session,peer,peerCount==count,pending,false,last!=frozen)==null,
              "no reuse of first lease and no fresh seal for unequal progress");
        check(witness(fresh.control,role,6,0,nonce,nativeEpoch,boundary)==0,"both retire without a second rejoin");
    }
    private static void cutAfterJointFirstData(Side fresh,DirectLinkOwner owner,long core,int role,int[] pixels,
            long nonce,long nativeEpoch,long boundary,long frozen,SafeRecoveryWindow admission,
            long now,String session,String peer,Path retryInvite,String key)throws Exception{
        FirstDataChannel channel=new FirstDataChannel(fresh.serial,role,false);
        check(owner.start(core,role,channel)&&cycles(core)==frozen,"both bind the fresh joint cable");
        check(witness(fresh.control,role,4,2,nonce,nativeEpoch,boundary)==2,"ready to exchange first fresh word");
        long began=System.nanoTime();
        boolean reached=false;
        while(since(began)<8000){
            int frame=owner.render(core,0,pixels,since(began));
            check(frame!=DirectLinkOwner.SOLO&&stat(core,4)==0,"cable stays alive through first mutual IRQ");
            if(stat(core,2)==5){reached=true;break;}
            Thread.sleep(frame>=0?15:1);
        }
        check(reached&&cycles(core)>frozen&&stat(core,6)==31&&read(core,0x0e00000c,1)==0x10&&
              DirectLinkNative.transfer(core)==0&&channel.heldCount==0&&channel.heldAnswer==null,
              "first fresh payload and IRQ actually observed; not merely queued");
        check(role==0?channel.sentOffer==1&&channel.receivedAnswer==1:
                      channel.receivedOffer==1&&channel.transmittedAnswer==1,
              "both actual serial directions used, exactly once");
        long last=cycles(core);
        int lastGuestFrames=stat(core,5);
        // Observation barrier only: these two IRQ counts have no seal,
        // no commitment to future work and no authority to open a lease.
        check(witness(fresh.control,role,5,5,nonce,nativeEpoch,boundary)==5,
              "both observed completion before the cut; no new bilateral idle seal");
        if(role==0)channel.close();
        else{
            began=System.nanoTime();
            while(!channel.isClosed()&&since(began)<2500)Thread.sleep(5);
            check(channel.isClosed(),"real EOF observed on first joint fresh data");
        }
        check(owner.render(core,0,pixels,now)==DirectLinkOwner.SOLO&&!owner.running()&&
              !owner.start(core,role,channel),"joint cut retires both owners and their channel");
        check(cycles(core)==last&&stat(core,5)==lastGuestFrames&&stat(core,2)==5&&stat(core,6)==31&&stat(core,1)==1&&
              stat(core,4)==0&&read(core,0x0e00000c,1)==0x10&&read(core,0x0e000008,1)==(role==0?0x62:0xae),
              "both keep exact first payload and IRQ without replay, extra cycles or rollback");
        check(admission.fresh(now,2,boundary,session,peer,true,true,true,true)==SafeRecoveryWindow.Result.REFUSED,
              "old grant consumed");
        check(witness(fresh.control,role,6,0,nonce,nativeEpoch,boundary)==0,"both terminated original fresh cable");
        try(Side retry=role==0?Side.host(retryInvite,key,nonce):Side.guest(retryInvite)){
            check(retry.nonce==nonce&&witness(retry.control,role,7,5,nonce,nativeEpoch,5)==5,
                  "third TLS connection reports matching already applied words only");
            check(SafeRecoveryWindow.open(2,5,now,5000,session,peer,false,false,false,false)==null,
                  "no retrospective confirmation or third cable from two new observations");
            check(witness(retry.control,role,8,0,nonce,nativeEpoch,5)==0,"both refuse a third attach");
            check(!owner.running()&&retry.serial.poll()==null&&cycles(core)==last&&stat(core,2)==5,
                  "no native serial traffic or game progress on refused reauthentication");
        }
    }
    private static void sendTerminalReceipt(DirectLanTls.AuthorizedStream control,int role,long nonce,long priorEpoch)
            throws Exception{
        DataOutputStream out=new DataOutputStream(control.output());
        out.writeInt(0x46494654);out.writeByte(role);out.writeLong(nonce);out.writeLong(priorEpoch);
        out.writeLong(2);out.writeLong(5);out.writeInt(0x7210);out.writeInt(0x9110);out.flush();
    }
    private static boolean receiveTerminalReceipt(DirectLanTls.AuthorizedStream control,int role,long nonce,
                                                  long priorEpoch)throws Exception{
        DataInputStream in=new DataInputStream(control.input());
        int first=in.read();
        if(first<0)return false;
        int magic=(first<<24)|(in.readUnsignedByte()<<16)|in.readUnsignedShort();
        check(magic==0x46494654&&in.readUnsignedByte()==(role^1)&&in.readLong()==nonce&&in.readLong()==priorEpoch&&
              in.readLong()==2&&in.readLong()==5&&in.readInt()==0x7210&&in.readInt()==0x9110,
              "exact role-bound pre-cut terminal receipt");
        return true;
    }
    private static final class ThirdCableChannel implements DirectLinkOwner.Channel {
        final DirectLanChannel actual;
        final int role;
        int egress,ingress;
        ThirdCableChannel(DirectLanWire wire,int role){actual=new DirectLanChannel(wire);this.role=role;}
        private void word(DirectLinkOwner.Packet p,int sender,int index){
            check(index>=0&&index<3&&p.kind==(sender==0?DirectLinkOwner.OFFER:DirectLinkOwner.ANSWER)&&
                  p.epoch==1&&p.round==index+1&&p.baud==index&&p.word==((sender==0?0x7220:0x9120)|index),
                  "only current third-session word is allowed; no older payload or repeat");
        }
        public boolean send(DirectLinkOwner.Packet p){
            if(p.kind!=DirectLinkOwner.MODE)word(p,role,egress++);
            return actual.send(p);
        }
        public DirectLinkOwner.Packet poll(){
            DirectLinkOwner.Packet p=actual.poll();
            if(p!=null&&p.kind!=DirectLinkOwner.MODE)word(p,role^1,ingress++);
            return p;
        }
        public boolean isClosed(){return actual.isClosed();}
        public void close(){actual.close();}
    }
    private static void sealThenThirdCable(Side fresh,DirectLinkOwner owner,long core,int role,int[] pixels,
            boolean lost,boolean activityGate,boolean revokeAfterChoice,
            long nonce,long nativeEpoch,long oldBoundary,long frozen,SafeRecoveryWindow admission,
            long now,String session,String peer,Path retryInvite,String key)throws Exception{
        FirstDataChannel second=new FirstDataChannel(fresh.serial,role,false);
        check(owner.start(core,role,second)&&cycles(core)==frozen,"both bind second cable");
        check(witness(fresh.control,role,4,2,nonce,nativeEpoch,oldBoundary)==2,"ready for sole second-session word");
        long began=System.nanoTime();
        boolean idle=false;
        while(since(began)<8000){
            int frame=owner.render(core,0,pixels,since(began));
            check(frame!=DirectLinkOwner.SOLO&&stat(core,4)==0,"second session completes and exits cleanly");
            if(stat(core,2)==5&&stat(core,3)==3&&!DirectLinkNative.multi(core)&&DirectLinkNative.transfer(core)==0){
                idle=true;break;
            }
            Thread.sleep(frame>=0?15:1);
        }
        check(idle&&cycles(core)>frozen&&stat(core,6)==31&&read(core,0x0e00000c,1)==0x10&&
              (role==0?second.sentOffer==1&&second.receivedAnswer==1:
                       second.receivedOffer==1&&second.transmittedAnswer==1),
              "two independent cores complete fifth IRQ and actually leave multi mode");
        long last=cycles(core);
        check(witness(fresh.control,role,5,5,nonce,nativeEpoch,5)==5,"both cores stopped at the next idle point");
        boolean sent=!lost||role==0;
        if(sent)sendTerminalReceipt(fresh.control,role,nonce,nativeEpoch);
        boolean received=receiveTerminalReceipt(fresh.control,role,nonce,nativeEpoch);
        if(lost&&role==1){
            check(received,"guest reads the real host receipt before losing its own");
            fresh.control.close(); // No reciprocal receipt: separate socket EOF at host.
        }
        check(received==(!lost||role==1),"lost receipt is actually one-directional");
        boolean sealed=sent&&received;
        if(sealed)
            check(witness(fresh.control,role,6,5,nonce,nativeEpoch,5)==5,"both positively close receipt exchange before cut");
        long opened=since(began);
        SafeRecoveryWindow next=SafeRecoveryWindow.open(2,5,opened,5000,session,peer,
                                        sealed,false,false,cycles(core)!=last);
        check((next!=null)==!lost,"record the second seal before the old cable closes, never afterward");
        second.close();
        check(owner.render(core,0,pixels,now)==DirectLinkOwner.SOLO&&!owner.running()&&cycles(core)==last&&stat(core,2)==5,
              "closing second cable preserves the fifth transfer");
        check(admission.fresh(now,2,oldBoundary,session,peer,true,true,true,true)==SafeRecoveryWindow.Result.REFUSED,
              "first grant never reusable");
        try(Side third=role==0?Side.host(retryInvite,key,nonce):Side.guest(retryInvite)){
            check(third.nonce==nonce&&witness(third.control,role,7,3,nonce,nativeEpoch,5)==3,
                  "fresh third cable presents only the proposed successor");
            ThirdCableChannel newest=new ThirdCableChannel(third.serial,role);
            boolean local;
            if(activityGate){
                check(next!=null&&!lost,"actual second seal required for owner ingress fixture");
                Object activity=new Object();
                long[] permissionRev={1};
                ArrayDeque<Runnable> ownerQueue=new ArrayDeque<>();
                DirectCableAttempt attempt=new DirectCableAttempt();
                DirectCableAttempt.Transport wifi=DirectCableAttempt.Transport.WIFI;
                java.util.function.Supplier<PlayerRecoveryIngress.Scope> scope=()->new PlayerRecoveryIngress.Scope(
                    activity,owner,core,1,1,1,permissionRev[0],wifi,true,true,
                    permissionRev[0]==1,cycles(core)==last);
                PlayerRecoveryIngress gate=new PlayerRecoveryIngress(scope.get(),next,session,peer,role,3,5,
                    attempt,scope,()->since(began),ownerQueue::add);
                PlayerRecoveryIngress.Prompt prompt=gate.offer(new PlayerRecoveryIngress.Candidate(
                    session,peer,3,5,wifi,role,true,true,newest));
                check(prompt!=null&&ownerQueue.isEmpty()&&!owner.running()&&cycles(core)==last,
                      "authenticated peer cannot enqueue, attach or tick before the local gesture");
                check(gate.decide(prompt,true)&&ownerQueue.size()==1&&!owner.running(),"local confirmation queues only");
                if(revokeAfterChoice){
                    if(role==0)ownerQueue.remove().run();
                    check(witness(third.control,role,71,owner.running()?3:0,nonce,nativeEpoch,5)==(role==0?0:3),
                          "one provisional bind established before remote gate revocation");
                    if(role==1){permissionRev[0]++;ownerQueue.remove().run();}
                }else ownerQueue.remove().run();
                local=owner.running();
                check(!attempt.starting()&&local==(!revokeAfterChoice||role==0)&&cycles(core)==last&&
                      newest.egress==0&&newest.ingress==0,"native bind follows the freshly rechecked local decision");
            }else{
                local=next!=null&&next.fresh(since(began),3,5,session,peer,true,true,
                       cycles(core)==last&&stat(core,2)==5,true)==SafeRecoveryWindow.Result.NEW_CLEAN_EPOCH;
            }
            long other=witness(third.control,role,8,local?3:0,nonce,nativeEpoch,5);
            if(revokeAfterChoice){
                check(other==(role==0?0:3),"lifecycle gate observes exactly the revoked opposite side");
                if(owner.running())owner.stop();
                check(!owner.running()&&cycles(core)==last&&stat(core,2)==5&&newest.egress==0&&newest.ingress==0&&
                      read(core,0x0e00000c,1)==0x10&&read(core,0x0e000008,1)==(role==0?0x62:0xae),
                      "revocation between local confirmation and owner start never transmits, advances or rolls back");
                return;
            }
            check(other==(lost?0:3)&&local==!lost,"absent pre-cut reciprocal receipt cannot be recreated");
            if(lost){
                check(!owner.running()&&third.serial.poll()==null&&cycles(core)==last&&stat(core,2)==5&&
                      stat(core,6)==31&&read(core,0x0e00000c,1)==0x10,
                      "both refuse third attach, no rollback after the asymmetric receipt");
                return;
            }
            if(!activityGate)check(owner.start(core,role,newest),"third empty cable begins only with surviving authentic seal");
            long thirdStarted=System.nanoTime();
            while(since(thirdStarted)<8000){
                int frame=owner.render(core,0,pixels,since(thirdStarted));
                check(frame!=DirectLinkOwner.SOLO&&stat(core,4)==0,"no prior traffic replayed on third cable");
                if(stat(core,7)==1){
                    check(stat(core,2)==8&&stat(core,6)==0x71f&&stat(core,1)==1&&newest.egress==3&&newest.ingress==3&&
                          read(core,0x0e00000c,1)==0x22&&read(core,0x0e000008,1)==(role==0?0x62:0xae),
                          "both get exactly three later IRQs/words, one boot and persistent local SRAM");
                    check(next.fresh(since(began),3,5,session,peer,true,true,true,true)==SafeRecoveryWindow.Result.REFUSED,
                          "second grant is one-shot too");
                    check(witness(third.control,role,9,8,nonce,nativeEpoch,8)==8,"both finished before closing");
                    return;
                }
                Thread.sleep(frame>=0?15:1);
            }
            throw new AssertionError("sealed third cable did not complete");
        }
    }
    private static void run(String[] args)throws Exception{
        final int role=Integer.parseInt(args[3]);
        final String scenario=args[4],session="independent-native-seal",peer="fixture-pair";
        check(role==0||role==1,"valid role");
        int revokeRole=scenario.equals("first-cut-host")?0:scenario.equals("first-cut-guest")?1:-1;
        boolean modeCut=scenario.equals("mode-cut-queued")||scenario.equals("mode-cut-observed");
        boolean jointCut=scenario.equals("data-cut-joint-unsealed");
        boolean lostReceipt=scenario.equals("data-cut-joint-lost-receipt");
        boolean revokeAfterChoice=scenario.equals("activity-revoked");
        boolean activityGate=revokeAfterChoice||scenario.equals("activity-consent");
        boolean thirdCable=lostReceipt||scenario.equals("data-cut-joint-sealed")||activityGate;
        boolean dataCut=scenario.equals("data-cut-answer")||jointCut||thirdCable;
        check(scenario.equals("quiet")||scenario.equals("expire")||scenario.equals("leave")||revokeRole>=0||modeCut||dataCut,
              "valid scenario");
        boolean host=role==0;
        long chosenNonce=host?new SecureRandom().nextLong():0;
        Path rendezvous=Paths.get(args[5]);
        Path oldInvite=rendezvous.resolve("old"),newInvite=rendezvous.resolve("new");
        DirectLinkOwner owner=new DirectLinkOwner();
        long core=open(args[1]);
        check(core!=0,"independent mGBA owner");
        try(Side old=host?Side.host(oldInvite,args[2],chosenNonce):Side.guest(oldInvite)){
            Transcript transcript=new Transcript(old.serial);
            check(owner.start(core,role,transcript),"old independent cable starts");
            int[] pixels=new int[LEN];
            long start=System.nanoTime();
            boolean idle=false;
            while(since(start)<8000){
                int frame=owner.render(core,0,pixels,since(start));
                check(frame!=DirectLinkOwner.SOLO&&stat(core,4)==0,"completed old cable did not fail");
                if(stat(core,3)==2&&stat(core,2)==4&&!DirectLinkNative.multi(core)&&DirectLinkNative.transfer(core)==0){
                    idle=true;break;
                }
                Thread.sleep(frame>=0?15:1);
            }
            check(idle&&stat(core,6)==15&&stat(core,1)==1,"old four exact IRQs and out of multi mode");
            long nativeEpoch=transcript.epoch(),frozen=cycles(core),boundary=stat(core,2);
            check(witness(old.control,role,1,1,old.nonce,nativeEpoch,boundary)==1,"bilateral seal before cut");
            long opened=since(start);
            long leaseMs=host&&scenario.equals("expire")?150:5000;
            SafeRecoveryWindow admission=SafeRecoveryWindow.open(1,boundary,opened,leaseMs,session,peer,true,false,false,false);
            check(admission!=null,"local recovery lease");
            old.serial.close();
            check(owner.render(core,0,pixels,since(start))==DirectLinkOwner.SOLO&&cycles(core)==frozen,
                  "old cable retires without advancing either independent game");
            if(host&&scenario.equals("expire")){
                // Delay only one owner beyond its own monotonic clock. The
                // other process keeps a separate (longer) valid lease.
                while(since(start)<opened+leaseMs+30)Thread.sleep(10);
            }
            try(Side fresh=host?Side.host(newInvite,args[2],old.nonce):Side.guest(newInvite)){
                check(fresh.nonce==old.nonce&&witness(fresh.control,role,2,2,old.nonce,nativeEpoch,boundary)==2,
                      "independently authenticated successor presented the exact old boundary");
                if(!host&&scenario.equals("leave"))admission.cancel();
                long now=since(start);
                SafeRecoveryWindow.Result actual=admission.fresh(now,2,boundary,session,peer,true,true,
                    cycles(core)==frozen&&stat(core,2)==4,true);
                SafeRecoveryWindow.Result expected=host&&scenario.equals("expire")?SafeRecoveryWindow.Result.EXPIRED:
                    !host&&scenario.equals("leave")?SafeRecoveryWindow.Result.REFUSED:
                    SafeRecoveryWindow.Result.NEW_CLEAN_EPOCH;
                check(actual==expected,"wrong local decision "+actual+" expected "+expected);
                long other=witness(fresh.control,role,3,actual==SafeRecoveryWindow.Result.NEW_CLEAN_EPOCH?2:0,
                                   old.nonce,nativeEpoch,boundary);
                check(other==0||other==2,"valid final vote");
                boolean both=actual==SafeRecoveryWindow.Result.NEW_CLEAN_EPOCH&&other==2;
                check(both==(scenario.equals("quiet")||revokeRole>=0||modeCut||dataCut),"no unilateral start after one negative decision");
                check(admission.fresh(now,2,boundary,session,peer,true,true,true,true)==SafeRecoveryWindow.Result.REFUSED,
                      "retired lease never reopens");
                if(!both){
                    check(!owner.running()&&cycles(core)==frozen&&stat(core,2)==4&&stat(core,6)==15&&stat(core,1)==1&&
                          read(core,0x0e000008,1)==(host?0x62:0xae),"refusal keeps actual core, four old words and SRAM");
                    check(witness(fresh.control,role,4,4,old.nonce,nativeEpoch,boundary)==4,"both reject before teardown");
                    System.out.println("INDEPENDENT_LINK_OK "+scenario+" role="+role+" local="+actual);
                    return;
                }
                if(revokeRole>=0){
                    cutBeforeFirstPacket(fresh,owner,core,role,pixels,revokeRole,revokeRole==0?60:160,
                        old.nonce,nativeEpoch,boundary,frozen,admission,now,session,peer);
                    System.out.println("INDEPENDENT_LINK_OK "+scenario+" role="+role+" revoked before first packet");
                    return;
                }
                if(modeCut){
                    cutAtFirstMode(fresh,owner,core,role,pixels,scenario.equals("mode-cut-observed"),
                        old.nonce,nativeEpoch,boundary,frozen,admission,now,session,peer);
                    System.out.println("INDEPENDENT_LINK_OK "+scenario+" role="+role+" retires with four original IRQs");
                    return;
                }
                if(dataCut){
                    if(thirdCable)
                        sealThenThirdCable(fresh,owner,core,role,pixels,lostReceipt,activityGate,revokeAfterChoice,old.nonce,nativeEpoch,boundary,frozen,
                                           admission,now,session,peer,rendezvous.resolve("retry"),args[2]);
                    else if(jointCut)
                        cutAfterJointFirstData(fresh,owner,core,role,pixels,old.nonce,nativeEpoch,boundary,frozen,admission,
                                              now,session,peer,rendezvous.resolve("retry"),args[2]);
                    else
                        cutAfterFirstData(fresh,owner,core,role,pixels,old.nonce,nativeEpoch,boundary,frozen,admission,now,session,peer);
                    System.out.println("INDEPENDENT_LINK_OK "+scenario+" role="+role+
                        (thirdCable&&!lostReceipt&&!revokeAfterChoice?" finished third cable at IRQs=":" retired after cut at IRQs=")+stat(core,2));
                    return;
                }
                check(owner.start(core,role,new DirectLanChannel(fresh.serial)),"start new empty independent cable");
                start=System.nanoTime();
                while(since(start)<8000){
                    int frame=owner.render(core,0,pixels,since(start));
                    check(frame!=DirectLinkOwner.SOLO&&stat(core,4)==0,"no stale words after independent reconnect");
                    if(stat(core,7)==1){
                        check(stat(core,2)==8&&stat(core,6)==255&&stat(core,1)==1&&
                              read(core,0x0e000008,1)==(host?0x62:0xae),"four later IRQs exactly once, no reboot, original SRAM");
                        check(witness(fresh.control,role,4,8,old.nonce,nativeEpoch,8)==8,"both finish before teardown");
                        System.out.println("INDEPENDENT_LINK_OK "+scenario+" role="+role+" local="+actual);
                        return;
                    }
                    Thread.sleep(frame>=0?15:1);
                }
                throw new AssertionError("independent quiet reconnect did not finish");
            }
        }finally{owner.stop();close(core);}
    }
    public static void main(String[] args)throws Exception{
        System.load(args[0]);
        run(args);
    }
}
