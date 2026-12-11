package com.gitsnup.mgbaandroid;

import java.io.InputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.net.InetAddress;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.security.KeyStore;
import java.security.SecureRandom;
import java.security.cert.X509Certificate;
import java.util.Arrays;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import javax.net.ssl.KeyManagerFactory;
import static com.gitsnup.mgbaandroid.DirectLinkHostTest.*;

/** Host only: same actual cores and owner instances across two pinned TLS sockets. */
public final class RecoveryNativeHoldout {
    private static final String SESSION="synthetic-session", PEER="role-pair";
    private static final class Mailbox implements DirectLinkOwner.Channel {
        final DirectLanChannel live;
        final long generation;
        final AtomicInteger rejected=new AtomicInteger();
        final ArrayBlockingQueue<DirectLinkOwner.Packet> extra=new ArrayBlockingQueue<>(2);
        Mailbox(DirectLanWire w,long generation){live=new DirectLanChannel(w);this.generation=generation;}
        boolean delayed(long from,DirectLinkOwner.Packet payload){
            if(from!=generation || live.isClosed()){rejected.incrementAndGet();return false;}
            return extra.offer(payload);
        }
        @Override public boolean send(DirectLinkOwner.Packet packet){return live.send(packet);}
        @Override public DirectLinkOwner.Packet poll(){
            DirectLinkOwner.Packet payload=extra.poll();
            return payload==null?live.poll():payload;
        }
        @Override public boolean isClosed(){return live.isClosed();}
        @Override public void close(){live.close();extra.clear();}
    }
    private static final class Pair implements AutoCloseable {
        final DirectLanTls.Host listen;
        final DirectLanWire host,guest;
        Pair(KeyManagerFactory km,X509Certificate certificate,ExecutorService jobs)throws Exception{
            listen=new DirectLanTls.Host(InetAddress.getLoopbackAddress(),km.getKeyManagers(),certificate,true);
            Future<DirectLanTls.AuthorizedStream> accepted=jobs.submit(()->listen.acceptChannel(()->true));
            guest=new DirectLanWire(DirectLanTls.joinChannel(DirectLanTls.parse(listen.invite.encode(),true)));
            host=new DirectLanWire(accepted.get(5,TimeUnit.SECONDS));
        }
        @Override public void close() throws Exception{host.close();guest.close();listen.close();}
    }
    private static final class Cut {
        final CyclicBarrier oldIdle=new CyclicBarrier(3);
        final CountDownLatch resume=new CountDownLatch(1);
        final CyclicBarrier newBound=new CyclicBarrier(2),newDone=new CyclicBarrier(2);
        volatile Pair fresh;
    }
    static int stat(long core,int which){return read(core,BASE+4*which,4);}
    private static void player(String rom,int side,Pair old,Cut c)throws Exception{
        DirectLinkOwner owner=new DirectLinkOwner();
        long core=open(rom);
        check(core!=0,"native core open");
        try{
            check(owner.start(core,side,new DirectLanChannel(side==0?old.host:old.guest)),"old TLS owner starts");
            long before=cycles(core);
            c.oldIdle.await(4,TimeUnit.SECONDS);
            check(c.resume.await(5,TimeUnit.SECONDS),"fresh transport availability");
            check(cycles(core)==before && stat(core,2)==0,"old idle fence holds without native progress");
            int[] pixels=new int[LEN];
            check(owner.render(core,0,pixels,0)==DirectLinkOwner.SOLO,"old EOF retires native owner");
            check(cycles(core)==before,"retire does not fabricate native progress");
            SafeRecoveryWindow admission=SafeRecoveryWindow.open(1,0,10,500,SESSION,PEER,true,false,false,false);
            check(admission!=null && admission.fresh(100,2,0,SESSION,PEER,true,true,true,true)==
                SafeRecoveryWindow.Result.NEW_CLEAN_EPOCH,"new epoch narrow boundary admission");
            Mailbox fresh=new Mailbox(side==0?c.fresh.host:c.fresh.guest,2);
            // Its serial epoch, round and baud could match the new owner.
            // Lease provenance, not the legacy payload's epoch, fences it.
            int kind=side==0?DirectLinkOwner.ANSWER:DirectLinkOwner.OFFER;
            DirectLinkOwner.Packet late=new DirectLinkOwner.Packet(kind,1,1,0xdead,0);
            check(late.valid()&&!fresh.delayed(1,late)&&fresh.rejected.get()==1,
                "late application callback from old socket rejected");
            check(owner.start(core,side,fresh),"same native owner starts a new clean cable");
            c.newBound.await(5,TimeUnit.SECONDS);
            long start=System.nanoTime();
            while(System.nanoTime()-start<TimeUnit.SECONDS.toNanos(8)){
                int frame=owner.render(core,0,pixels,TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-start));
                check(frame!=DirectLinkOwner.SOLO && stat(core,4)==0,"no stale serial word reached native game");
                if(stat(core,7)==1){
                    check(stat(core,2)==8&&stat(core,6)==255,"fresh exact transfers both epochs");
                    check(read(core,0x0e000008,1)==(side==0?0x62:0xae),"local private SRAM correct");
                    check(admission.fresh(110,2,0,SESSION,PEER,true,true,true,true)==SafeRecoveryWindow.Result.REFUSED,
                        "no duplicate admission");
                    c.newDone.await(5,TimeUnit.SECONDS);
                    return;
                }
                Thread.sleep(frame>=0?15:1);
            }
            throw new AssertionError("clean epoch did not complete");
        } finally {owner.stop();close(core);}
    }
    private static void uncertain(String rom,int role,Pair old,CountDownLatch began,CountDownLatch held,
                                  CountDownLatch committed,CountDownLatch stopped)throws Exception{
        DirectLinkOwner owner=new DirectLinkOwner();
        long core=open(rom);
        check(core!=0,"negative native core open");
        DirectLanChannel live=new DirectLanChannel(role==0?old.host:old.guest);
        DirectLinkOwner.Channel wire=new DirectLinkOwner.Channel(){
            public boolean send(DirectLinkOwner.Packet p){
                if(role==1&&p.kind==DirectLinkOwner.ANSWER){held.countDown();return true;}
                return live.send(p);
            }
            public DirectLinkOwner.Packet poll(){return live.poll();}
            public boolean isClosed(){return live.isClosed();}
            public void close(){live.close();}
        };
        try{
            check(owner.start(core,role,wire),"negative owner starts");
            began.countDown();
            check(began.await(5,TimeUnit.SECONDS),"both negative owners");
            int[] pixels=new int[LEN];
            long start=System.nanoTime();
            while(System.nanoTime()-start<TimeUnit.SECONDS.toNanos(7)){
                int frame=owner.render(core,0,pixels,TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-start));
                if(frame==DirectLinkOwner.SOLO){
                    check(role==1 && held.getCount()==0 && stopped.await(3,TimeUnit.SECONDS),
                          "connection closed before uncertainty fence");
                    return;
                }
                if(held.getCount()==0 && role==0){
                    check(frame==DirectLinkOwner.PENDING&&stat(core,2)==0,"host waits before answer is delivered");
                    check(committed.await(4,TimeUnit.SECONDS),"guest never committed the offered word");
                    check(stat(core,2)==0,"host never saw a cable acknowledgement from guest");
                    check(SafeRecoveryWindow.open(1,0,10,500,SESSION,PEER,true,true,false,false)==null,
                          "guest IRQ does not prove remote commit; recovery must refuse");
                    old.host.close();old.guest.close();stopped.countDown();
                    check(owner.render(core,0,pixels,10)==DirectLinkOwner.SOLO && stat(core,2)==0,
                          "cut retires host without manufacturing a result");
                    return;
                }
                if(role==1&&stat(core,2)==1){
                    check(held.getCount()==0&&stat(core,6)==1&&stat(core,4)==0,
                          "guest consumed actual offered word/native IRQ before ANSWER leaves");
                    committed.countDown();
                    check(stopped.await(4,TimeUnit.SECONDS),"host did not cut at the asymmetric barrier");
                    check(owner.render(core,0,pixels,10)==DirectLinkOwner.SOLO&&stat(core,2)==1,
                          "teardown preserves one already committed guest result, not replay or rollback");
                    return;
                }
                Thread.sleep(frame>=0?15:1);
            }
            throw new AssertionError("missing actual native withheld answer");
        }finally{owner.stop();close(core);}
    }
    private static void jointUnsealed(String rom,int role,Pair old,CyclicBarrier both,
                                      CountDownLatch cut)throws Exception{
        DirectLinkOwner owner=new DirectLinkOwner();
        long core=open(rom);
        check(core!=0,"joint cutoff core open");
        try{
            check(owner.start(core,role,new DirectLanChannel(role==0?old.host:old.guest)),"joint cutoff owner starts");
            int[] pixels=new int[LEN];
            long start=System.nanoTime();
            while(System.nanoTime()-start<TimeUnit.SECONDS.toNanos(8)){
                int frame=owner.render(core,0,pixels,TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-start));
                check(frame!=DirectLinkOwner.SOLO&&stat(core,4)==0,"joint cutoff fixture errors before first IRQ");
                if(stat(core,2)!=0){
                    check(stat(core,2)==1&&stat(core,6)==1,"one exact IRQ and data observation on this owner");
                    long paused=cycles(core);
                    both.await(5,TimeUnit.SECONDS);
                    check(cut.await(5,TimeUnit.SECONDS),"cut before any bilateral seal");
                    check(owner.render(core,0,pixels,10)==DirectLinkOwner.SOLO&&stat(core,2)==1&&cycles(core)==paused,
                          "observed native IRQ retained exactly once without more game progress");
                    return;
                }
                Thread.sleep(frame>=0?15:1);
            }
            throw new AssertionError("both sides must commit prior to cutoff");
        }finally{owner.stop();close(core);}
    }
    private static void jointCutoff(String[] args,KeyManagerFactory km,X509Certificate cert,ExecutorService jobs)throws Exception{
        CyclicBarrier both=new CyclicBarrier(3);
        CountDownLatch cut=new CountDownLatch(1);
        try(Pair old=new Pair(km,cert,jobs)){
            Future<?> a=jobs.submit(()->{jointUnsealed(args[4],0,old,both,cut);return null;});
            Future<?> b=jobs.submit(()->{jointUnsealed(args[5],1,old,both,cut);return null;});
            both.await(8,TimeUnit.SECONDS);
            old.host.close();old.guest.close();
            cut.countDown();
            a.get(6,TimeUnit.SECONDS);b.get(6,TimeUnit.SECONDS);
        }finally{cut.countDown();}
        try(DirectLanTls.Host wrong=new DirectLanTls.Host(InetAddress.getLoopbackAddress(),km.getKeyManagers(),cert,true)){
            AtomicInteger prompted=new AtomicInteger();
            Future<DirectLanTls.AuthorizedStream> rejected=jobs.submit(()->wrong.acceptChannel(()->{
                prompted.incrementAndGet();return true;
            }));
            String[] parts=wrong.invite.encode().split(":",-1);
            parts[3]=(parts[3].charAt(0)=='A'?"B":"A")+parts[3].substring(1);
            try(DirectLanTls.AuthorizedStream unexpected=DirectLanTls.joinChannel(DirectLanTls.parse(String.join(":",parts),true))){
                throw new AssertionError("different certificate pin accepted");
            }catch(javax.net.ssl.SSLHandshakeException expected){/* leaf pin mismatch before consent */}
            try{rejected.get(5,TimeUnit.SECONDS);throw new AssertionError("wrong pin reached handoff");}
            catch(ExecutionException expected){check(expected.getCause() instanceof java.io.IOException,"TLS refusal");}
            check(prompted.get()==0,"different pin never prompts an owner");
        }
        // Run under a distinct pinned TLS session. These two separate
        // fixture values are deliberately confirmation of the observations,
        // not wire-format fields or declarations of an old bilateral seal.
        try(DirectLanTls.Host retry=new DirectLanTls.Host(InetAddress.getLoopbackAddress(),km.getKeyManagers(),cert,true)){
            Future<DirectLanTls.AuthorizedStream> accepted=jobs.submit(()->retry.acceptChannel(()->true));
            try(DirectLanTls.AuthorizedStream g=DirectLanTls.joinChannel(DirectLanTls.parse(retry.invite.encode(),true));
                DirectLanTls.AuthorizedStream h=accepted.get(5,TimeUnit.SECONDS)){
                g.output().write(0x61);g.output().flush();
                check(h.input().read()==0x61,"first freshly authenticated observation");
                check(SafeRecoveryWindow.open(1,1,10,500,SESSION,PEER,false,false,false,false)==null,
                      "a single witness never creates a lost old seal");
                h.output().write(0x62);h.output().flush();
                check(g.input().read()==0x62,"second freshly authenticated observation");
                check(SafeRecoveryWindow.open(1,1,10,500,SESSION,PEER,false,false,false,false)==null,
                      "both witnesses of old results are still not a bilateral idle seal");
                check(SafeRecoveryWindow.open(1,1,10,500,SESSION,PEER,true,false,true,false)==null,
                      "even a retained seal cannot authorize retained work");
            }
        }
        System.out.println("PASS both native IRQs survive cut; fresh TLS witnesses do not replace lost idle seal or clear pending work");
    }
    /** Records the exact four completed words in each direction, without replacing the owner. */
    static final class Transcript implements DirectLinkOwner.Channel {
        final DirectLanChannel wire;
        final DirectLinkOwner.Packet[] offer=new DirectLinkOwner.Packet[4],answer=new DirectLinkOwner.Packet[4];
        int offers,answers;
        Transcript(DirectLanWire w){wire=new DirectLanChannel(w);}
        private void record(DirectLinkOwner.Packet p){
            if(p==null||p.kind==DirectLinkOwner.MODE)return;
            if(p.kind==DirectLinkOwner.OFFER){check(offers<4,"unexpected old offer");offer[offers++]=p;}
            else {check(answers<4,"unexpected old answer");answer[answers++]=p;}
        }
        public boolean send(DirectLinkOwner.Packet p){
            if(!wire.send(p))return false;
            record(p);return true;
        }
        public DirectLinkOwner.Packet poll(){DirectLinkOwner.Packet p=wire.poll();record(p);return p;}
        public boolean isClosed(){return wire.isClosed();}
        public void close(){wire.close();}
        long epoch(){
            check(offers==4&&answers==4,"all old serial payloads were delivered");
            final long epoch=offer[0].epoch;
            for(int i=0;i<4;i++){
                check(offer[i].epoch==epoch&&answer[i].epoch==epoch&&offer[i].round==i+1&&answer[i].round==i+1,
                      "exact old serial phase and order");
                check(offer[i].word==(0x7200|i)&&answer[i].word==(0x9100|i)&&offer[i].baud==i&&answer[i].baud==i,
                      "exact canonical old serial transcript");
            }
            return epoch;
        }
    }
    private static final class ControlPair implements AutoCloseable {
        final DirectLanTls.Host listen;
        final DirectLanTls.AuthorizedStream host,guest;
        ControlPair(KeyManagerFactory km,X509Certificate cert,ExecutorService jobs)throws Exception{
            listen=new DirectLanTls.Host(InetAddress.getLoopbackAddress(),km.getKeyManagers(),cert,true);
            Future<DirectLanTls.AuthorizedStream> accepted=jobs.submit(()->listen.acceptChannel(()->true));
            guest=DirectLanTls.joinChannel(DirectLanTls.parse(listen.invite.encode(),true));
            host=accepted.get(5,TimeUnit.SECONDS);
        }
        DirectLanTls.AuthorizedStream at(int role){return role==0?host:guest;}
        public void close()throws Exception{host.close();guest.close();listen.close();}
    }
    private static final class SealedCut {
        final long nonce=new SecureRandom().nextLong();
        final boolean wrongEpoch;
        final int localProgressRole;
        SealedCut(boolean wrongEpoch,int localProgressRole){
            this.wrongEpoch=wrongEpoch;this.localProgressRole=localProgressRole;
        }
        final CyclicBarrier sealed=new CyclicBarrier(3),newBound=new CyclicBarrier(2),newDone=new CyclicBarrier(2);
        final CountDownLatch resume=new CountDownLatch(1);
        volatile Pair fresh;
        volatile ControlPair freshControl;
    }
    /* Test sidecar only: never feed witness bytes to DirectLanWire or to released framing. */
    static long witness(DirectLanTls.AuthorizedStream stream,int role,int phase,long epoch,long nonce,
                                long transcriptEpoch,long boundary)throws Exception{
        DataOutputStream out=new DataOutputStream(stream.output());
        out.writeInt(0x5345414c);out.writeInt(phase);out.writeInt(role);
        out.writeLong(nonce);out.writeLong(transcriptEpoch);out.writeLong(boundary);out.writeLong(epoch);out.flush();
        DataInputStream in=new DataInputStream(stream.input());
        check(in.readInt()==0x5345414c&&in.readInt()==phase&&in.readInt()==(role^1)&&in.readLong()==nonce&&
              in.readLong()==transcriptEpoch&&in.readLong()==boundary,"old transcript identifies opposite fresh owner");
        return in.readLong();
    }
    private static void sealedPlayer(String rom,int role,Pair old,ControlPair control,SealedCut cut)throws Exception{
        DirectLinkOwner owner=new DirectLinkOwner();
        long core=open(rom);
        check(core!=0,"seal native core open");
        Transcript transcript=new Transcript(role==0?old.host:old.guest);
        try{
            check(owner.start(core,role,transcript),"seal old owner starts");
            int[] pixels=new int[LEN];
            long start=System.nanoTime();
            boolean idle=false;
            while(System.nanoTime()-start<TimeUnit.SECONDS.toNanos(8)){
                int frame=owner.render(core,0,pixels,TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-start));
                check(frame!=DirectLinkOwner.SOLO&&stat(core,4)==0,"old native cable succeeded before idle");
                if(stat(core,3)==2&&stat(core,2)==4&&!DirectLinkNative.multi(core)&&DirectLinkNative.transfer(core)==0){
                    idle=true;break;
                }
                Thread.sleep(frame>=0?15:1);
            }
            check(idle&&stat(core,6)==15&&stat(core,1)==1,"first four native IRQs, out of multi mode");
            long serialEpoch=transcript.epoch(),boundary=stat(core,2),frozen=cycles(core);
            check(witness(control.at(role),role,1,1,cut.nonce,serialEpoch,boundary)==1,"both peers seal old boundary before cut");
            check(cycles(core)==frozen&&stat(core,2)==4&&!DirectLinkNative.multi(core)&&DirectLinkNative.transfer(core)==0,
                  "no later actions before seal");
            long opened=TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-start);
            SafeRecoveryWindow admission=SafeRecoveryWindow.open(1,boundary,opened,5000,SESSION,PEER,true,false,false,false);
            check(admission!=null,"old witness retained by this owner");
            check(SafeRecoveryWindow.open(1,boundary,opened,5000,SESSION,PEER,true,false,true,false)==null,
                  "pending queued work cannot be authorized even with this seal");
            cut.sealed.await(8,TimeUnit.SECONDS);
            check(cut.resume.await(8,TimeUnit.SECONDS),"fresh channels ready");
            check(owner.render(core,0,pixels,opened)==DirectLinkOwner.SOLO&&cycles(core)==frozen&&stat(core,2)==4,
                  "old socket EOF does not repeat or advance native game");
            long newEpoch=witness(cut.freshControl.at(role),role,2,cut.wrongEpoch?3:2,cut.nonce,serialEpoch,boundary);
            long now=TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-start);
            check(cycles(core)==frozen,"no native work during fresh agreement");
            SafeRecoveryWindow.Result result=admission.fresh(now,newEpoch,boundary,SESSION,PEER,true,true,true,true);
            if(cut.wrongEpoch){
                check(newEpoch==3&&result==SafeRecoveryWindow.Result.REFUSED&&
                      admission.fresh(now,2,boundary,SESSION,PEER,true,true,true,true)==SafeRecoveryWindow.Result.REFUSED&&
                      !owner.running()&&cycles(core)==frozen&&stat(core,2)==4,
                      "wrong authenticated epoch retires both attempts without rebinding or advancing");
                return;
            }
            check(newEpoch==2&&result==SafeRecoveryWindow.Result.NEW_CLEAN_EPOCH,
                  "matching successor authorizes an empty lease");
            check(admission.fresh(now,newEpoch,boundary,SESSION,PEER,true,true,true,true)==SafeRecoveryWindow.Result.REFUSED,
                  "clean lease authorization is one shot");
            // A real local callback can race with the admitted handoff: once
            // EOF has freed the old native lock, the solo frame entry point
            // does work. Inject on the owner thread, not by forging a flag.
            if(role==cut.localProgressRole){
                int guestFrames=stat(core,5);
                int rc=frameSolo(core,0,pixels);
                check(rc>=0&&cycles(core)>frozen&&stat(core,2)==4,
                      "local solo callback really advanced the synthetic game after admission, rc="+rc+
                      " cycles="+cycles(core)+" old="+frozen+" prior/new guest frames="+guestFrames+"/"+stat(core,5));
                // One host video frame may end at the precise raster boundary
                // before the fixture increments its guest frame marker.
                if(stat(core,5)==guestFrames){
                    check(frameSolo(core,0,pixels)>=0&&stat(core,2)==4,"bounded second solo frame, no extra transfer");
                }
                check(stat(core,5)>guestFrames&&stat(core,2)==4,"guest code actually observed a new frame");
            }
            long localCycles=cycles(core);
            int localFrames=stat(core,5),localStage=stat(core,3);
            boolean stillHere=localCycles==frozen&&stat(core,2)==boundary&&stat(core,4)==0&&
                localStage==2&&!DirectLinkNative.multi(core)&&DirectLinkNative.transfer(core)==0;
            long otherVote=witness(cut.freshControl.at(role),role,3,stillHere?newEpoch:0,cut.nonce,serialEpoch,boundary);
            check(otherVote==0||otherVote==newEpoch,"invalid final vote");
            check(cycles(core)==localCycles&&stat(core,5)==localFrames&&stat(core,3)==localStage,
                  "voting must not rewrite or advance the observed native state");
            if(cut.localProgressRole>=0){
                check(!((stillHere)&&(otherVote==newEpoch))&&
                      (role==cut.localProgressRole?!stillHere&&otherVote==newEpoch:stillHere&&otherVote==0),
                      "one late local callback causes a bilateral refusal before attaching");
                check(!owner.running()&&stat(core,2)==4&&stat(core,6)==15&&stat(core,1)==1&&
                      read(core,0x0e000008,1)==(role==0?0x62:0xae),
                      "refusal retains once-only old results and private SRAM, no rollback");
                check(admission.fresh(now,newEpoch,boundary,SESSION,PEER,true,true,true,true)==SafeRecoveryWindow.Result.REFUSED,
                      "raced attempt cannot be retried");
                return;
            }
            check(stillHere&&otherVote==newEpoch,"both pre-bind votes must confirm a quiet core");
            check(owner.start(core,role,new DirectLanChannel(role==0?cut.fresh.host:cut.fresh.guest)),"same owner, new pinned cable");
            cut.newBound.await(5,TimeUnit.SECONDS);
            start=System.nanoTime();
            while(System.nanoTime()-start<TimeUnit.SECONDS.toNanos(8)){
                int frame=owner.render(core,0,pixels,TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-start));
                check(frame!=DirectLinkOwner.SOLO&&stat(core,4)==0,"no stale results after sealed epoch");
                if(stat(core,7)==1){
                    check(stat(core,2)==8&&stat(core,6)==255&&stat(core,1)==1,"exactly four further IRQs with no reboot/replay");
                    check(read(core,0x0e000008,1)==(role==0?0x62:0xae),"original local SRAM preserved");
                    cut.newDone.await(5,TimeUnit.SECONDS);return;
                }
                Thread.sleep(frame>=0?15:1);
            }
            throw new AssertionError("did not complete after sealed reconnect");
        } finally {owner.stop();close(core);}
    }
    private static void sealedRecovery(String[] args,KeyManagerFactory km,X509Certificate cert,ExecutorService jobs,boolean wrongEpoch,int localProgressRole)throws Exception{
        SealedCut cut=new SealedCut(wrongEpoch,localProgressRole);
        try(Pair old=new Pair(km,cert,jobs);ControlPair control=new ControlPair(km,cert,jobs)){
            Future<?> a=jobs.submit(()->{sealedPlayer(args[2],0,old,control,cut);return null;});
            Future<?> b=jobs.submit(()->{sealedPlayer(args[3],1,old,control,cut);return null;});
            try{
                cut.sealed.await(10,TimeUnit.SECONDS);
                old.host.close();old.guest.close();
                try(Pair fresh=new Pair(km,cert,jobs);ControlPair freshControl=new ControlPair(km,cert,jobs)){
                    cut.fresh=fresh;cut.freshControl=freshControl;cut.resume.countDown();
                    a.get(12,TimeUnit.SECONDS);b.get(12,TimeUnit.SECONDS);
                }
            }catch(Exception failure){
                cut.resume.countDown();
                if(a.isDone())a.get();
                if(b.isDone())b.get();
                throw failure;
            }
        }
        System.out.println(wrongEpoch?
            "PASS wrong fresh epoch after a real bilateral idle seal: both native cores remain paused at four IRQs":
            localProgressRole>=0?
            "PASS late solo frame from role "+localProgressRole+" after fresh agreement blocks both binds, preserves observed native state":
            "PASS sealed four old native IRQs and transcript before cut; same cores receive four new IRQs exactly once");
    }
    static final class FixtureIdentity {
        final KeyManagerFactory managers;
        final X509Certificate certificate;
        FixtureIdentity(KeyManagerFactory managers,X509Certificate certificate){
            this.managers=managers;this.certificate=certificate;
        }
    }
    /** Only reads the one-run fixture; no passphrase literal, argument, or environment variable. */
    static FixtureIdentity loadFixtureIdentity(String key)throws Exception{
        byte[] encoded=Files.readAllBytes(Paths.get(key+".pass"));
        char[] pass=new char[encoded.length];
        try{
            check(encoded.length==64,"invalid ephemeral identity source");
            for(int i=0;i<encoded.length;i++){
                int byteValue=encoded[i]&255;
                check((byteValue>='0'&&byteValue<='9')||(byteValue>='a'&&byteValue<='f'),"invalid ephemeral identity source");
                pass[i]=(char)byteValue;
            }
            KeyStore store=KeyStore.getInstance("PKCS12");
            try(InputStream in=Files.newInputStream(Paths.get(key))){store.load(in,pass);}
            KeyManagerFactory km=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
            km.init(store,pass);
            return new FixtureIdentity(km,(X509Certificate)store.getCertificate("test"));
        }finally{Arrays.fill(pass,'\0');Arrays.fill(encoded,(byte)0);}
    }
    public static void main(String[] args)throws Exception{
        System.load(args[0]);
        FixtureIdentity identity=loadFixtureIdentity(args[1]);
        KeyManagerFactory km=identity.managers;
        X509Certificate certificate=identity.certificate;
        ExecutorService jobs=Executors.newFixedThreadPool(4);
        jointCutoff(args,km,certificate,jobs);
        sealedRecovery(args,km,certificate,jobs,true,-1);
        sealedRecovery(args,km,certificate,jobs,false,0);
        sealedRecovery(args,km,certificate,jobs,false,1);
        sealedRecovery(args,km,certificate,jobs,false,-1);
        Cut c=new Cut();
        try(Pair old=new Pair(km,certificate,jobs)){
            Future<?> a=jobs.submit(()->{player(args[2],0,old,c);return null;});
            Future<?> b=jobs.submit(()->{player(args[3],1,old,c);return null;});
            c.oldIdle.await(5,TimeUnit.SECONDS);
            old.host.close();old.guest.close();
            try(Pair fresh=new Pair(km,certificate,jobs)){
                c.fresh=fresh;c.resume.countDown();
                a.get(12,TimeUnit.SECONDS);b.get(12,TimeUnit.SECONDS);
            }
            System.out.println("PASS two unchanged JNI owners: fresh pinned TLS and eight exact transfers; prior lease bytes fenced before core");
            try(Pair negative=new Pair(km,certificate,jobs)){
                CountDownLatch began=new CountDownLatch(2),held=new CountDownLatch(1),committed=new CountDownLatch(1),stopped=new CountDownLatch(1);
                Future<?> a2=jobs.submit(()->{uncertain(args[4],0,negative,began,held,committed,stopped);return null;});
                Future<?> b2=jobs.submit(()->{uncertain(args[5],1,negative,began,held,committed,stopped);return null;});
                a2.get(9,TimeUnit.SECONDS);b2.get(9,TimeUnit.SECONDS);
                System.out.println("PASS guest commits native IRQ while ANSWER stays off wire; no false host IRQ or recovery");
            }
        }finally{jobs.shutdownNow();}
    }
}
