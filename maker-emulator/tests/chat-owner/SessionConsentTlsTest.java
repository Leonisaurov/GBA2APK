package com.gitsnup.mgbaandroid;

import com.gba2apk.coop.CoopProfile;
import com.gba2apk.coop.CoopProfile.VerifiedCoopProfile;

import javax.net.ssl.KeyManagerFactory;
import java.net.InetAddress;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.Signature;
import java.security.cert.X509Certificate;
import java.security.spec.ECGenParameterSpec;
import java.util.Arrays;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;

public final class SessionConsentTlsTest {
    private static final int SIZE=16*1024*1024;
    private final KeyManagerFactory keys=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
    private final X509Certificate cert;
    private final VerifiedCoopProfile profile,other;
    private SessionConsentTlsTest(String keyStore)throws Exception{
        char[] password="localhost-test".toCharArray();
        KeyStore local=KeyStore.getInstance("PKCS12");
        try(java.io.InputStream in=Files.newInputStream(Paths.get(keyStore))){local.load(in,password);}
        keys.init(local,password);Arrays.fill(password,'\0');
        cert=(X509Certificate)local.getCertificate("localhost");
        KeyPairGenerator ec=KeyPairGenerator.getInstance("EC");
        ec.initialize(new ECGenParameterSpec("secp256r1"));
        KeyPair signer=ec.generateKeyPair();
        profile=profile(signer,(byte)42);
        other=profile(signer,(byte)43);
    }
    private static VerifiedCoopProfile profile(KeyPair signer,byte id)throws Exception{
        // Authored descriptor ids used only by the localhost fixture; no cart loaded.
        byte[] out=new byte[32];Arrays.fill(out,id);
        byte[] signed=ByteBuffer.allocate(112).put(new byte[]{'G','C','P','R',1,7,0,0})
                .putInt(SIZE).putInt(SIZE).put(new byte[64]).put(out).array();
        Signature ecdsa=Signature.getInstance("SHA256withECDSA");ecdsa.initSign(signer.getPrivate());
        ecdsa.update("GBA2APK/COOP-PROFILE/V1\0".getBytes(StandardCharsets.US_ASCII));
        ecdsa.update(signed);byte[] der=ecdsa.sign();
        byte[] record=ByteBuffer.allocate(113+der.length).put(signed).put((byte)der.length).put(der).array();
        return new CoopProfile.Verifier(signer.getPublic().getEncoded()).parseVerified(record,out,SIZE);
    }
    private static long now(){return TimeUnit.NANOSECONDS.toMillis(System.nanoTime());}
    private static void require(boolean ok,String why){if(!ok)throw new AssertionError(why);}

    private static final class Trace implements DirectCoopOwner.Link {
        final DirectCoopSession session;
        int positions, keyboardFrames, textFrames, offers, accepts, identities, cancellations;
        boolean holdInbound,suppressPresence;
        Trace(DirectCoopSession session){this.session=session;}
        public boolean host(){return session.host();}
        public boolean closed(){return session.closed();}
        public boolean chatCapable(){return session.chatCapable();}
        public boolean busyCapable(){return session.busyCapable();}
        public long busyEpoch(){return session.busyEpoch();}
        public byte[] poll(){return holdInbound?null:session.poll();}
        public void close(){session.close();}
        public void send(byte[] data)throws java.io.IOException{
            if(suppressPresence&&data[0]==3)return;
            session.send(data);
            if(data[0]==3)positions++;
            if(data[0]==4){
                if(data[2]==DirectCoopConsent.REQUEST)offers++;
                if(data[2]==DirectCoopConsent.ACCEPT)accepts++;
                if(data[2]==DirectCoopConsent.IDENTITY)identities++;
                if(data[2]==DirectCoopConsent.CANCEL)cancellations++;
            }
            if(data[0]==0x47)textFrames++;
            if(data[0]==0x48)keyboardFrames++;
        }
    }

    private static final class Pair implements AutoCloseable {
        final DirectCoopSession x,y;
        final Trace wireA,wireB;
        final ChatOwnerTest.Native a=new ChatOwnerTest.Native(true), b=new ChatOwnerTest.Native(true);
        final DirectCoopOwner A,B;
        Pair(DirectCoopSession host,DirectCoopSession joining)throws Exception{
            x=host;y=joining;
            a.x=2;b.x=5;
            wireA=new Trace(x);wireB=new Trace(y);
            A=new DirectCoopOwner(a,wireA,s->{});B=new DirectCoopOwner(b,wireB,s->{});
            require(A.startAndBind(x::start)&&B.startAndBind(y::start),"start both owners");
        }
        void until(BooleanSupplier condition,String label)throws Exception{
            long end=now()+3500;
            do{if(condition.getAsBoolean())return;step();}while(now()<end);
            require(condition.getAsBoolean(),label);
        }
        void step()throws Exception{long t=now();A.pulse(t);B.pulse(t);Thread.sleep(17);}
        void steps(int count)throws Exception{while(count-->0)step();}
        @Override public void close(){A.retire(false);B.retire(false);x.close();y.close();}
    }

    private Pair connect(boolean accept,VerifiedCoopProfile joinProfile)throws Exception{
        return connect(accept,joinProfile,true,true);
    }

    private Pair connect(boolean accept,VerifiedCoopProfile joinProfile,boolean hostChat,boolean guestChat)throws Exception{
        InetAddress address=InetAddress.getByAddress(new byte[]{127,0,0,1});
        try(DirectCoopLanTls.Host host=new DirectCoopLanTls.Host(address,keys.getKeyManagers(),cert,true)){
            FutureTask<DirectCoopSession> hostSide=new FutureTask<>(()->DirectCoopSession.fromLan(host.accept(()->accept),profile,hostChat));
            Thread waiting=new Thread(hostSide,"local-test-invite");
            waiting.setDaemon(true);
            waiting.start();
            DirectCoopSession x=null,y=null;
            try{
                DirectCoopLanTls.Invite invite=DirectCoopLanTls.parse(host.invite.encode(),true);
                y=DirectCoopSession.fromLan(DirectCoopLanTls.join(invite),joinProfile,guestChat);
                x=hostSide.get(5,TimeUnit.SECONDS);
                if(!accept||joinProfile==other)throw new AssertionError("unexpected admission");
                return new Pair(x,y);
            }catch(java.io.IOException refused){
                try{
                    x=hostSide.get(5,TimeUnit.SECONDS);
                    throw new AssertionError("asymmetric admission",refused);
                }catch(ExecutionException bothDenied){
                    require(!accept||joinProfile==other,"unexpected TLS failure: "+refused);
                    require(bothDenied.getCause() instanceof java.io.IOException,"host failed at wrong layer");
                    String hostError=accept?"v3 profile not mutually accepted":"Invitación rechazada";
                    String joinError=accept?"v3 profile not mutually accepted":"El anfitrión no aceptó la conexión";
                    require(hostError.equals(bothDenied.getCause().getMessage())&&joinError.equals(refused.getMessage()),
                            "unexpected rejection layer: "+bothDenied.getCause()+" / "+refused);
                    return null;
                }finally{if(x!=null)x.close();if(y!=null)y.close();}
            }catch(Exception|AssertionError denied){
                if(x!=null)x.close();if(y!=null)y.close();
                throw denied;
            }
        }
    }
    private void asymmetricChatOptIn(boolean hostOptsIn)throws Exception{
        try(Pair p=connect(true,profile,hostOptsIn,!hostOptsIn)){
            require(!p.x.chatCapable()&&!p.y.chatCapable()&&!p.x.busyCapable()&&!p.y.busyCapable()
                        &&p.x.busyEpoch()==0&&p.y.busyEpoch()==0,
                    "one opted-in peer cannot open chat or keyboard capability");
            p.until(()->p.a.menu==2&&p.b.menu==2,"ordinary game invitation available without chat");
            p.a.choose(2,4);
            p.until(()->p.b.menu==1,"ordinary incoming offer available without chat");
            p.b.choose(1,1);
            p.until(()->p.a.publishes>=2&&p.b.publishes>=2,"ordinary play still starts with consent");
            p.b.x=3;
            p.until(()->p.a.remoteX==3,"peers are adjacent");

            // Present both exact guest-shaped drafts; even the locally opted-in
            // side has no authority to inspect or acknowledge the local outbox.
            p.a.text(1);p.b.text(1);
            p.a.stage=4;p.b.stage=4;p.steps(4);
            p.a.stage=5;p.b.stage=5;p.steps(4);
            p.a.stage=0;p.b.stage=0;
            p.a.x=6;p.b.x=8;
            p.until(()->p.a.remoteX==8&&p.b.remoteX==6,"moves after local prompts still cross the same carrier");
            require(p.a.reads==0&&p.b.reads==0&&p.a.acks==0&&p.b.acks==0
                        &&p.wireA.textFrames==0&&p.wireB.textFrames==0
                        &&p.wireA.keyboardFrames==0&&p.wireB.keyboardFrames==0
                        &&p.A.pollChatNotice()==null&&p.B.pollChatNotice()==null
                        &&!p.A.retired()&&!p.B.retired(),"no text or keyboard frames without bilateral opt-in");
        }
        System.out.println("FIRERED_LOOPBACK_TLS_ASYMMETRIC_CHAT_OPT_IN_PRESERVES_PLAY_WITHOUT_TEXT hostOptsIn="+hostOptsIn);
    }

    private void keyboardRound(Pair p,DirectCoopChat.Receipt old)throws Exception{
        p.b.x=3;
        p.until(()->p.a.remoteX==3,"adjacent real peer position reached the host");
        p.steps(6);
        p.a.stage=4;
        p.until(()->p.wireA.keyboardFrames==1,"native-shaped opening sent to real TLS");
        p.a.stage=5;p.a.frozen=true;
        p.until(()->!old.canPresent(),"receiving the pause retires the old visible caption");
        int pa=p.wireA.positions,pb=p.wireB.positions,ta=p.wireA.textFrames;
        int ack=p.a.acks;
        p.a.text(2);
        p.steps(165);
        require(!p.A.retired()&&!p.B.retired(),"quiet survives more than 120 heartbeats on a live carrier");
        require(p.wireA.positions==pa&&p.wireB.positions==pb&&p.wireA.textFrames==ta&&p.a.acks==ack,
                "no position, text or outbox ACK during the keyboard pause");
        require(p.B.pollChatNotice()==null,"quiet peer has no caption");
        p.a.stage=6;p.a.frozen=false;
        p.until(()->p.wireA.keyboardFrames==2,"local keyboard return sent to real TLS");
        require(p.wireA.textFrames==ta,"RETURN alone cannot send text");
        p.a.stage=0;
        final DirectCoopChat.Receipt[] next={null};
        p.until(()->(next[0]=p.B.pollChatNotice())!=null,"fresh position exchange unlocks the pending text");
        p.steps(9);
        require(ChatOwnerTest.hello(next[0])&&p.wireA.textFrames==ta+1&&p.a.acks==ack+1
                &&p.B.pollChatNotice()==null&&!old.canPresent(),"exactly once after both fresh field positions");
        System.out.println("FIRERED_LOOPBACK_TLS_KEYBOARD_QUIET_AND_ONE_CONFIRMED_TEXT_OK");
    }

    private void crossedOffers()throws Exception{
        try(Pair p=connect(true,profile)){
            p.until(()->p.a.menu==2&&p.b.menu==2,"cable ready before both offers");
            // Hold owner delivery only; both actual TLS writers and readers
            // remain live. This exercises two outstanding game offers, not
            // a response to a request that has already been read.
            p.wireA.holdInbound=p.wireB.holdInbound=true;
            p.a.choose(2,4);p.b.choose(2,4);
            p.until(()->p.wireA.offers==1&&p.wireB.offers==1,"both game offers on the wire");
            p.wireA.holdInbound=p.wireB.holdInbound=false;
            p.until(()->p.a.menu==2&&p.b.menu==2,"crossed offers retire to idle");
            p.steps(12);
            require(p.wireA.accepts+p.wireB.accepts+p.wireA.identities+p.wireB.identities==0
                    &&p.wireA.positions+p.wireB.positions+p.a.publishes+p.b.publishes==0,
                    "crossing did not stand in for explicit acceptance");
            p.b.choose(2,4);
            p.until(()->p.a.menu==1,"fresh reverse-direction invite after crossing");
            p.a.choose(1,1);
            p.until(()->p.a.publishes>=2&&p.b.publishes>=2,"fresh consent admits independent fields");
            require(p.wireB.offers==2&&p.wireA.accepts==1&&p.wireB.accepts==0
                    &&p.wireA.identities==1&&p.wireB.identities==1
                    &&p.a.remoteX==5&&p.b.remoteX==2&&p.a.x==2&&p.b.x==5,
                    "only the fresh grant exchanged identities and positions");
        }
        System.out.println("FIRERED_LOOPBACK_TLS_CROSSED_OFFERS_DO_NOT_SHARE_AND_FRESH_CONSENT_OK");
    }

    private void withdrawalWhileAcceptInFlight(boolean hostInvites)throws Exception{
        try(Pair p=connect(true,profile)){
            DirectCoopOwner request=hostInvites?p.A:p.B;
            ChatOwnerTest.Native requester=hostInvites?p.a:p.b, responder=hostInvites?p.b:p.a;
            Trace requestTrace=hostInvites?p.wireA:p.wireB, responseTrace=hostInvites?p.wireB:p.wireA;
            p.until(()->requester.menu==2&&responder.menu==2,"idle for explicit withdrawal");
            requester.choose(2,4);
            p.until(()->responder.menu==1,"original invitation displayed");
            int retired=request.pendingWithdrawalTicket();
            int originalResponderTicket=responder.ticket;
            require(retired>0,"requester has an exact withdrawal ticket");
            // Hold delivery to the owner, not the real TLS writer or reader.
            // The responder has acted, but the requester hasn't processed ACCEPT.
            requestTrace.holdInbound=true;
            responder.choose(1,1);
            p.until(()->responseTrace.accepts==1,"anonymous ACCEPT emitted on real TLS");
            require(request.withdraw(retired,now())&&requestTrace.cancellations==1
                        &&request.pendingWithdrawalTicket()==0,"explicit cancellation wins before commitment");
            requestTrace.holdInbound=false;
            p.until(()->requester.menu==2&&responder.menu==2,"both sides retire the original game prompt");
            p.steps(12);
            require(requestTrace.identities==0&&responseTrace.identities==0
                        &&requestTrace.positions==0&&responseTrace.positions==0
                        &&requester.profileCalls==0&&responder.profileCalls==0,
                    "an anonymous ACCEPT in flight never shares identities, locations or native profiles");

            requester.choose(2,4);
            p.until(()->responder.menu==1&&responder.ticket>originalResponderTicket,"replacement has its own prompt");
            int replacement=request.pendingWithdrawalTicket();
            require(replacement>retired&&!request.withdraw(retired,now())
                        &&request.pendingWithdrawalTicket()==replacement&&requestTrace.cancellations==1,
                    "an obsolete UI withdrawal cannot cancel the replacement offer");
            responder.choose(1,1);
            p.until(()->requester.publishes>=2&&responder.publishes>=2,"fresh explicit acceptance admits both");
            require(requestTrace.offers==2&&responseTrace.accepts==2
                        &&requestTrace.identities==1&&responseTrace.identities==1
                        &&requester.profileCalls==1&&responder.profileCalls==1
                        &&requester.remoteX==responder.x&&responder.remoteX==requester.x,
                    "only the replacement grant shares peers, exactly once");
            require(!request.withdraw(replacement,now())&&requestTrace.cancellations==1,
                    "a committed game grant cannot be withdrawn as if it were a pending invite");
        }
        System.out.println("FIRERED_LOOPBACK_TLS_WITHDRAWAL_WINS_BEFORE_REQUESTER_COMMIT hostInvites="+hostInvites);
    }

    private void delayedPresenceOnSameCarrier()throws Exception{
        try(Pair p=connect(true,profile)){
            p.until(()->p.a.menu==2&&p.b.menu==2,"cable ready for delay control");
            p.a.choose(2,4);
            p.until(()->p.b.menu==1,"delay control incoming invite");
            p.b.choose(1,1);
            p.until(()->p.a.publishes>=2&&p.b.publishes>=2,"live field before receive delay");
            p.wireA.holdInbound=true;
            int oldWrites=p.a.publishes;
            p.b.x=6;
            long started=now();
            while(now()-started<1500)p.step();
            require(!p.A.retired()&&!p.B.retired()&&p.a.remoteX==5&&p.a.publishes==oldWrites,
                    "short one-way read stall neither accepts hidden movement nor ends the session");
            p.wireA.holdInbound=false;
            p.until(()->p.a.remoteX==6,"queued ordered movement recovers on same authenticated stream");
            require(p.wireA.offers==1&&p.wireB.accepts==1&&p.wireA.identities==1
                    &&p.wireB.identities==1&&p.a.x==2&&p.b.x==6,"same independent positions and consent grants");
            // A prolonged complete loss has no valid recovery grant. Stop
            // movement reports at the trace boundary (the real TLS stays up),
            // so the owner deadline, not transport queue capacity, is tested.
            p.wireB.suppressPresence=true;
            p.until(()->p.A.retired()&&p.B.retired(),"long one-way outage expires and closes the peer");
            require(p.a.disarms==1&&p.b.disarms==1,"expired field was dropped once at both ends");
        }
        System.out.println("FIRERED_LOOPBACK_TLS_SHORT_DELAY_RECOVERS_LONG_OUTAGE_RETIRES_OK");
    }

    private void overlappingKeyboardTraffic(boolean hostReturnsFirst)throws Exception{
        try(Pair p=connect(true,profile)){
            p.b.x=3;
            p.until(()->p.a.menu==2&&p.b.menu==2,"fresh cable for overlap");
            p.a.choose(2,4);p.until(()->p.b.menu==1,"request before overlap");
            p.b.choose(1,1);
            p.until(()->p.a.remoteX==3&&p.b.remoteX==2,"both actual owner mailboxes reflect the close peer");
            p.steps(8);
            // A new live tile contradicts the nearby point still in the cache.
            p.a.x=20;p.a.stage=4;p.step();
            require(p.wireA.keyboardFrames==0,"a distant visible opening cannot quiet the peer");
            p.a.x=2;p.a.stage=0;p.steps(18);
            require(p.a.remoteX==3&&p.b.remoteX==2,"exact adjacency restored on both sides");
            p.wireA.holdInbound=p.wireB.holdInbound=true;
            p.a.stage=p.b.stage=4;
            p.until(()->p.wireA.keyboardFrames==1&&p.wireB.keyboardFrames==1,"both independent OPEN records");
            ChatOwnerTest.Native first=hostReturnsFirst?p.a:p.b,second=hostReturnsFirst?p.b:p.a;
            Trace firstWire=hostReturnsFirst?p.wireA:p.wireB,secondWire=hostReturnsFirst?p.wireB:p.wireA;
            // The first guest never samples stage 5. Both actual TLS readers
            // now drain the outstanding crossed OPEN records before any RETURN.
            first.frozen=true;
            second.stage=5;second.frozen=true;
            p.wireA.holdInbound=p.wireB.holdInbound=false;
            int pa=p.wireA.positions,pb=p.wireB.positions;
            p.steps(12);
            p.a.text(1);p.b.text(1);
            first.stage=6;first.frozen=false;
            p.until(()->firstWire.keyboardFrames==2,"fresh explicit RETURN without a sampled typing frame");
            first.stage=0;
            p.steps(15);
            require(secondWire.keyboardFrames==1&&p.wireA.positions==pa&&p.wireB.positions==pb
                &&p.wireA.textFrames+p.wireB.textFrames+p.a.acks+p.b.acks==0,
                "one RETURN leaves both owners quiet while the other keyboard stays open");
            second.stage=6;second.frozen=false;
            p.until(()->secondWire.keyboardFrames==2,"second keyboard return");
            second.stage=0;
            final DirectCoopChat.Receipt[] next={null,null};
            p.until(()->{
                if(next[0]==null)next[0]=p.A.pollChatNotice();
                if(next[1]==null)next[1]=p.B.pollChatNotice();
                return next[0]!=null&&next[1]!=null;
            },"both fresh field reports release both pending messages");
            p.steps(8);
            require(!p.A.retired()&&!p.B.retired()&&p.wireA.positions>pa&&p.wireB.positions>pb
                &&p.wireA.textFrames==1&&p.wireB.textFrames==1&&p.a.acks==1&&p.b.acks==1
                &&ChatOwnerTest.hello(next[0])&&ChatOwnerTest.hello(next[1])
                &&p.A.pollChatNotice()==null&&p.B.pollChatNotice()==null,
                "the shared field resumes and each confirmed text appears once");
        }
        System.out.println("FIRERED_LOOPBACK_TLS_OVERLAP_AND_FAST_RETURN_OK hostFirst="+hostReturnsFirst);
    }

    private void run()throws Exception{
        require(connect(false,profile)==null,"host must explicitly allow the cable");
        require(connect(true,other)==null,"different certified profile refused");
        asymmetricChatOptIn(true);
        asymmetricChatOptIn(false);
        crossedOffers();
        withdrawalWhileAcceptInFlight(true);
        withdrawalWhileAcceptInFlight(false);
        delayedPresenceOnSameCarrier();
        overlappingKeyboardTraffic(true);
        overlappingKeyboardTraffic(false);
        try(Pair p=connect(true,profile)){
            p.until(()->p.a.menu==2&&p.b.menu==2,"both show invite, not a shared field");
            p.steps(8);
            require(p.a.publishes==0&&p.b.publishes==0,"cable isn't play consent");
            p.a.choose(2,4);
            p.until(()->p.b.menu==1,"real incoming invitation");
            p.b.choose(1,2);
            p.until(()->p.a.menu==2&&p.b.menu==2,"rejected control and both return to idle");
            require(p.a.publishes==0&&p.b.publishes==0,"denial doesn't reveal either scene");
            p.a.choose(2,4);
            p.until(()->p.b.menu==1,"new game invite");
            p.b.choose(1,1);
            p.until(()->p.a.publishes>=2&&p.b.publishes>=2,"both publish only after distinct accept");
            require(p.a.remoteX==5&&p.b.remoteX==2&&p.a.remoteMap==7&&p.b.remoteMap==7
                    &&p.a.remoteY==4&&p.b.remoteY==4&&p.a.x==2&&p.b.x==5,
                    "the peer positions reach only the independent guest mailboxes");
            p.a.text(1);
            final DirectCoopChat.Receipt[] receipt={null};
            p.until(()->(receipt[0]=p.B.pollChatNotice())!=null,"ordered text after consent over TLS");
            require(ChatOwnerTest.hello(receipt[0])&&receipt[0].canPresent(),"exact peer receipt");
            keyboardRound(p,receipt[0]);
            p.x.close();
            p.until(()->p.A.retired()&&p.B.retired(),"real TLS EOF retires the field");
            require(!receipt[0].canPresent(),"no stale peer caption across real EOF");
            require(p.a.disarms==1&&p.b.disarms==1,"each guest drops its field authorization exactly once");
        }
        try(Pair replacement=connect(true,profile)){
            replacement.until(()->replacement.a.menu==2&&replacement.b.menu==2,"fresh cable");
            replacement.steps(12);
            require(replacement.a.publishes==0&&replacement.b.publishes==0&&replacement.B.pollChatNotice()==null,
                    "fresh cable cannot restore old game consent or caption");
        }
        System.out.println("FIRERED_LOOPBACK_TLS_DOUBLE_CONSENT_REJECT_REJOIN_NO_STALE_FIELD_OK");
    }
    public static void main(String[] args)throws Exception{
        System.load(args[1]);
        new SessionConsentTlsTest(args[0]).run();
    }
}
