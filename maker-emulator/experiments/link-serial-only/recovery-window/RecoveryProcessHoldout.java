package com.gitsnup.mgbaandroid;

import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.SecureRandom;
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
    private static void run(String[] args)throws Exception{
        final int role=Integer.parseInt(args[3]);
        final String scenario=args[4],session="independent-native-seal",peer="fixture-pair";
        check(role==0||role==1,"valid role");
        int revokeRole=scenario.equals("first-cut-host")?0:scenario.equals("first-cut-guest")?1:-1;
        check(scenario.equals("quiet")||scenario.equals("expire")||scenario.equals("leave")||revokeRole>=0,"valid scenario");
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
                check(both==(scenario.equals("quiet")||revokeRole>=0),"no unilateral start after one negative decision");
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
