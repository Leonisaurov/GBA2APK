package com.gitsnup.mgbaandroid;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.ArrayDeque;
import java.util.Arrays;

final class ChatOwnerTest {
    static void ok(boolean b){if(!b)throw new AssertionError();}
    static final class Native implements DirectCoopOwner.Core {
        boolean exact,frozen,fieldHidden,armResult=true; int armCalls,disarms; boolean cleared; Runnable onArm=()->{}; int menuWrites,profileCalls,samples; Runnable onProfile=()->{}; long heartbeat,epoch; int menu,ticket,reply,action,n,commit,map=7,x=3,stage,acks,reads,publishes;
        byte[] next;
        int remoteMap=-1,remoteX=-1,remoteY=-1;
        Native(boolean exact){this.exact=exact;}
        public boolean exactChatProfile(){return exact;}
        public int keyboardStage(){return stage;}
        public byte[] confirmedText(){reads++;return next==null?null:next.clone();}
        public boolean ackText(long e,long t){ok(e==epoch&&t>0);acks++;return true;}
        public boolean arm(){armCalls++;onArm.run();return armResult;}
        public long[] menuPoll(){return new long[]{frozen?heartbeat:++heartbeat,0,reply,action};}
        public int nextTicket(){return ++n;}
        public boolean menuWrite(int k,int t,int f){menuWrites++;menu=k;ticket=t;return true;}
        public byte[] localName(int t,int d){return new byte[]{65,0,0,0,0,0,0,0,0};}
        public boolean profile(int t,int c,byte[] name,int look){profileCalls++;onProfile.run();return true;}
        public long[] sample(){samples++;return new long[]{heartbeat,epoch,commit,epoch==0?1:stage==5||fieldHidden?8:9,map,x,4,1};}
        public boolean publish(long e,long sender,int c,int seq,int map,int x,int y,int flags){epoch=e;commit=c;publishes++;
            if(seq>0){remoteMap=map;remoteX=x;remoteY=y;}
            return true;}
        public void disarm(boolean clear){disarms++;cleared=clear;}
        void choose(int k,int value){ok(menu==k);reply=ticket;action=value;}
        void text(int ticket){next=ByteBuffer.allocate(13).order(ByteOrder.LITTLE_ENDIAN)
            .putInt((int)epoch).putInt(ticket).put(new byte[]{72,101,108,108,111}).array();}
    }
    static final class Wire implements DirectCoopOwner.Link {
        final boolean host,cap; boolean closed,failNext,busy; long generation; Wire peer; byte[] last,lastBusy; int sent,positions,busyCount;
        ArrayDeque<byte[]> incoming=new ArrayDeque<>();
        boolean closeOnEmptyPoll;
        Wire(boolean h,boolean c){host=h;cap=c;}
        public boolean host(){return host;}
        public boolean chatCapable(){return cap;}
        public boolean busyCapable(){return busy;}
        public long busyEpoch(){return generation;}
        public boolean closed(){return closed;}
        public byte[] poll(){
            byte[] next=incoming.poll();
            if(next==null&&closeOnEmptyPoll){closed=true;closeOnEmptyPoll=false;}
            return next;
        }
        public void close(){closed=true;}
        public void send(byte[] p)throws IOException{
            if(p[0]==0x47){
                if(failNext)throw new IOException("synthetic queue refused");
                sent++;last=p.clone();
            }
            if(p[0]==3)positions++;
            if(p[0]==0x48){busyCount++;lastBusy=p.clone();}
            peer.incoming.add(p.clone());
        }
    }
    static final class Rig {
        Native a,b; Wire x,y; DirectCoopOwner A,B; long now;
        java.util.List<String> aNotices=new java.util.ArrayList<>(), bNotices=new java.util.ArrayList<>();
        Rig(boolean exact,boolean capability){
            a=new Native(exact);b=new Native(exact);
            x=new Wire(true,capability);y=new Wire(false,capability);x.peer=y;y.peer=x;
            A=new DirectCoopOwner(a,x,aNotices::add);B=new DirectCoopOwner(b,y,bNotices::add);
            ok(A.bind()&&B.bind());
        }
        void ticks(int n){ticks(n,1);}
        void ticks(int n,int ms){while(n-->0){now+=ms;A.pulse(now);B.pulse(now);}}
        void grant(){ticks(3);a.choose(2,4);ticks(3);b.choose(1,1);ticks(36);}
    }
    static boolean hello(DirectCoopChat.Receipt receipt){
        return receipt!=null&&"Hello".equals(receipt.text);
    }
    private static void backlogDoesNotRenewPresentation(){
        Rig r=new Rig(true,true);r.grant();
        r.a.text(1);r.ticks(1);long intake=r.now;
        // Keep both real owners live, exchanging current presence while UI isn't draining.
        r.ticks(80,50);
        DirectCoopChat.Receipt expired=r.B.pollChatNotice();
        ok(hello(expired)&&expired.receivedAt==intake);
        DirectChatPolicy policy=new DirectChatPolicy();ok(policy.open(1));
        ok(policy.put(1,1,expired.text,expired.receivedAt,r.now-1));
        ok("Hello".equals(policy.read(r.now-1)));
        ok(policy.read(r.now)==null);
        ok(!policy.put(1,2,expired.text,expired.receivedAt,r.now));
        ok(r.B.pollChatNotice()==null);
        r.a.text(2);r.ticks(1);
        DirectCoopChat.Receipt fresh=r.B.pollChatNotice();
        ok(hello(fresh)&&fresh.receivedAt==r.now);
        ok(policy.put(1,3,fresh.text,fresh.receivedAt,r.now));
        System.out.println("PASS owner backlog does not refresh chat TTL, fresh text renders");
    }
    private static void stalePeerRevokesPostedTextWithFrozenGuest(){
        Rig r=new Rig(true,true);r.grant();
        r.a.text(1);r.ticks(1);
        DirectCoopChat.Receipt old=r.B.pollChatNotice();
        ok(hello(old)&&old.canPresent());
        // Refresh presence without a new caption, then stop both incoming
        // presence and guest heartbeats. An owner pulse is still running.
        r.ticks(18,20);
        ok(r.y.incoming.isEmpty());
        // Hold an authentic new peer presence until after the stale interval.
        for(int i=0;i<6&&r.y.incoming.isEmpty();i++)r.A.pulse(++r.now);
        byte[] delayed=r.y.incoming.remove();
        ok(delayed[0]==3);
        r.b.frozen=true;
        r.B.pulse(r.now+=2300);
        ok(old.canPresent()&&!r.B.retired());
        r.B.pulse(r.now+=250);
        ok(!r.B.retired()&&r.B.pollChatNotice()==null);
        if(old.canPresent())throw new AssertionError("posted receipt survived stale peer with no guest heartbeat");
        r.b.frozen=false;
        r.y.incoming.add(delayed);
        for(int i=0;i<6&&r.x.incoming.isEmpty();i++)r.B.pulse(++r.now);
        ok(!r.x.incoming.isEmpty());
        r.ticks(30);
        r.a.text(2);r.ticks(3);
        ok(hello(r.B.pollChatNotice())&&!old.canPresent());
        System.out.println("PASS peer freshness revokes posted receipts even without guest heartbeat");
    }
    private static void frozenLocalFieldRevokesPostedText(){
        for(boolean changeMap:new boolean[]{false,true}){
            Rig r=new Rig(true,true);r.grant();
            r.a.text(1);r.ticks(2);
            DirectCoopChat.Receipt old=r.B.pollChatNotice();
            ok(hello(old)&&old.canPresent());
            r.b.frozen=true;
            r.ticks(3);
            ok(old.canPresent()&&!r.B.retired());
            if(changeMap)r.b.map=8;else r.b.fieldHidden=true;
            r.ticks(1);
            // A caption already handed to the UI must be invalidated even
            // if no subsequent chat arrives and nobody polls the inbox.
            if(old.canPresent())throw new AssertionError("posted caption survived local field loss without heartbeat, map="+changeMap);
            ok(!r.B.retired());
            r.b.map=7;r.b.fieldHidden=false;
            r.ticks(1);
            ok(!old.canPresent()&&r.B.pollChatNotice()==null);
            r.b.frozen=false;r.ticks(18);
            r.a.text(2);r.ticks(3);
            ok(hello(r.B.pollChatNotice())&&!old.canPresent());
        }
        System.out.println("PASS local field loss invalidates posted text without a new heartbeat");
    }
    private static void postedTextCannotCrossMapScope(){
        Rig r=new Rig(true,true);r.grant();
        r.a.text(1);r.ticks(2);
        DirectCoopChat.Receipt old=r.B.pollChatNotice();
        ok(hello(old)&&old.canPresent());
        r.b.map=8;r.ticks(1);
        if(old.canPresent())throw new AssertionError("posted text remained eligible after leaving its map");
        r.b.map=7;r.ticks(24);
        ok(!old.canPresent());
        r.a.text(2);r.ticks(2);
        DirectCoopChat.Receipt fresh=r.B.pollChatNotice();
        ok(hello(fresh)&&fresh.canPresent());
        r.y.close();r.B.pulse(++r.now);
        ok(!fresh.canPresent());
        System.out.println("PASS posted chat stays scoped to its field entry; a return admits only fresh text");
    }
    private static void rapidPeerReturnStillRetiresPostedText(){
        Rig r=new Rig(true,true);r.grant();
        r.a.text(1);r.ticks(3);
        DirectCoopChat.Receipt old=r.B.pollChatNotice();
        ok(hello(old)&&old.canPresent()&&r.y.incoming.isEmpty());
        // An authenticated ordered stream can batch both map updates in one pulse.
        r.a.map=8;
        for(int i=0;i<6;i++)r.A.pulse(++r.now);
        r.a.map=7;
        for(int i=0;i<6;i++)r.A.pulse(++r.now);
        ok(r.y.incoming.size()>=2&&r.y.incoming.size()<=4);
        r.B.pulse(++r.now);
        if(old.canPresent())throw new AssertionError("same-pulse peer return kept a previous-map receipt");
        r.ticks(18);
        r.a.text(2);r.ticks(3);
        DirectCoopChat.Receipt fresh=r.B.pollChatNotice();
        ok(hello(fresh)&&fresh.canPresent()&&!old.canPresent());
        System.out.println("PASS ordered peer exit and return in one pump retire old posted text");
    }
    private static void alreadyRenderedCaptionExpiresWithFieldScope(){
        Rig r=new Rig(true,true);r.grant();
        r.a.text(1);r.ticks(1);
        DirectCoopChat.Receipt old=r.B.pollChatNotice();
        ok(hello(old)&&old.canPresent());
        DirectChatPolicy screen=new DirectChatPolicy();ok(screen.open(1));
        ok(screen.put(1,1,old.text,old.receivedAt,r.now,old::canPresent));
        ok("Hello".equals(screen.read(r.now)));
        r.a.map=8;r.ticks(1);
        if(screen.read(r.now)!=null)throw new AssertionError("already visible text survived the field boundary");
        r.a.map=7;r.ticks(18);
        ok(screen.read(r.now)==null);
        r.a.text(2);r.ticks(3);
        DirectCoopChat.Receipt fresh=r.B.pollChatNotice();
        ok(hello(fresh)&&!screen.put(1,2,old.text,old.receivedAt,r.now,old::canPresent));
        ok(screen.put(1,3,fresh.text,fresh.receivedAt,r.now,fresh::canPresent));
        ok("Hello".equals(screen.read(r.now)));
        r.y.close();r.B.pulse(++r.now);
        ok(screen.read(r.now)==null);
        System.out.println("PASS already visible captions clear on map exit or close; next scope admits fresh text");
    }
    private static void fastMapBoundaryIsPublished(){
        Rig r=new Rig(true,true);r.grant();
        r.a.text(1);r.ticks(1);
        DirectCoopChat.Receipt old=r.B.pollChatNotice();
        ok(hello(old)&&old.canPresent());
        int before=r.x.positions;
        r.a.map=8;r.ticks(1);
        if (r.x.positions!=before+1||old.canPresent())
            throw new AssertionError("an observed map exit between periodic positions was not announced");
        r.a.map=7;r.ticks(1);
        ok(r.x.positions==before+2&&!old.canPresent());
        r.ticks(18);
        r.a.text(2);r.ticks(1);
        ok(hello(r.B.pollChatNotice())&&!old.canPresent());
        System.out.println("PASS short field exit between periodic updates is published and retires old chat");
    }
    private static void replacedIncomingGamePrompt(){
        Rig r=new Rig(false,false);
        r.y.incoming.add(DirectCoopConsent.frame(DirectCoopConsent.REQUEST,2,null));
        r.B.pulse(++r.now);r.B.pulse(++r.now);
        ok(r.b.menu==1&&r.b.ticket>0);
        int firstTicket=r.b.ticket;
        r.b.choose(1,1);
        // Both ordered frames may be drained in the same owner pulse.
        r.y.incoming.add(DirectCoopConsent.frame(DirectCoopConsent.CANCEL,2,null));
        r.y.incoming.add(DirectCoopConsent.frame(DirectCoopConsent.REQUEST,4,null));
        r.B.pulse(++r.now);
        if(!r.x.incoming.isEmpty())throw new AssertionError("retired game ticket answered replacement request");
        r.B.pulse(++r.now);
        ok(r.b.menu==1&&r.b.ticket>firstTicket);
        r.b.choose(1,1);r.B.pulse(++r.now);
        ok(Arrays.equals(r.x.incoming.poll(),DirectCoopConsent.frame(DirectCoopConsent.ACCEPT,4,null)));
        ok(r.x.incoming.isEmpty());
        System.out.println("PASS game menu replacement CANCEL+REQUEST and fresh explicit consent");
    }
    private static void reconnectWithRetainedOfferAndWithdrawal(){
        Rig r=new Rig(false,false);
        r.A.pulse(++r.now);r.A.pulse(++r.now);
        r.a.choose(2,4);r.A.pulse(++r.now);
        int oldTicket=r.A.pendingWithdrawalTicket();
        ok(oldTicket>0&&oldTicket==r.a.reply);
        ok(Arrays.equals(r.y.incoming.poll(),DirectCoopConsent.frame(DirectCoopConsent.REQUEST,2,null)));
        r.x.close();r.A.pulse(++r.now);
        ok(r.A.retired()&&r.A.pendingWithdrawalTicket()==0);

        // Reuse the same Core with the guest reply/ticket held across retirement.
        Wire fresh=new Wire(true,false),other=new Wire(false,false);
        fresh.peer=other;other.peer=fresh;
        DirectCoopOwner replacement=new DirectCoopOwner(r.a,fresh,s->{});
        ok(replacement.bind());
        replacement.pulse(++r.now);replacement.pulse(++r.now);
        ok(other.incoming.isEmpty()&&r.a.menu==2&&r.a.ticket>oldTicket);
        r.a.choose(2,4);replacement.pulse(++r.now);
        int newTicket=replacement.pendingWithdrawalTicket();
        ok(newTicket>oldTicket);
        ok(Arrays.equals(other.incoming.poll(),DirectCoopConsent.frame(DirectCoopConsent.REQUEST,2,null)));
        // Protocol IDs restart on a new link; the local withdrawal tickets must not.
        ok(!r.A.withdraw(oldTicket,++r.now)&&!replacement.withdraw(oldTicket,++r.now));
        ok(other.incoming.isEmpty()&&replacement.pendingWithdrawalTicket()==newTicket);
        ok(replacement.withdraw(newTicket,++r.now));
        ok(Arrays.equals(other.incoming.poll(),DirectCoopConsent.frame(DirectCoopConsent.CANCEL,2,null)));
        ok(other.incoming.isEmpty()&&replacement.pendingWithdrawalTicket()==0);
        System.out.println("PASS reconnect retained offer and retired withdrawal with reused wire request ID");
    }
    private static void freshOrderedSceneRefreshesChatInSamePulse(){
        for(boolean reordered:new boolean[]{false,true}){
            Rig r=new Rig(true,true);r.grant();
            while(r.x.positions==0 || !r.y.incoming.isEmpty())r.ticks(1);
            int last=r.x.positions;
            while(r.x.positions==last)r.ticks(1);
            // Stop B at the last processed presence and queue fresh input at A.
            long deadline=r.now+2500;
            last=r.x.positions;
            for(int i=0;i<5;i++)r.A.pulse(++r.now);
            r.a.text(1);r.A.pulse(++r.now);
            ok(r.x.positions==last+1&&r.y.incoming.size()==2);
            byte[] presence=r.y.incoming.remove(), message=r.y.incoming.remove();
            ok(presence[0]==3&&message[0]==0x47);
            r.y.incoming.add(reordered?message:presence);
            r.y.incoming.add(reordered?presence:message);
            r.B.pulse(deadline);
            ok(!r.B.retired());
            DirectCoopChat.Receipt receipt=r.B.pollChatNotice();
            if(reordered?receipt!=null:!hello(receipt))
                throw new AssertionError("new presence must refresh only later chat in the same owner pulse");
        }
        System.out.println("PASS fresh ordered presence refreshes later chat within the same owner pulse");
    }
    private static void closeObservedInsideDrainRetiresTheField(){
        Rig live=new Rig(true,true);live.grant();
        live.a.text(1);live.ticks(2);
        DirectCoopChat.Receipt shown=live.B.pollChatNotice();
        ok(hello(shown)&&shown.canPresent()&&live.y.incoming.isEmpty());
        live.y.closeOnEmptyPoll=true;
        live.B.pulse(++live.now);
        if(!live.B.retired()||shown.canPresent())
            throw new AssertionError("known close must retire old captions in the same owner pulse");
        Rig offer=new Rig(true,true);
        offer.ticks(3);offer.a.choose(2,4);
        int oldWrites=offer.a.menuWrites;
        offer.x.closeOnEmptyPoll=true;
        offer.A.pulse(++offer.now);
        ok(offer.A.retired()&&offer.a.menuWrites==oldWrites&&offer.y.incoming.isEmpty());
        System.out.println("PASS close during owner drain revokes a visible caption and prevents a pending offer");
    }
    private static void bindRollsBackAnAlreadyClosedRoute(){
        for(int cut=0;cut<5;cut++){
            Native core=new Native(true);
            Wire wire=new Wire(true,true);
            DirectCoopOwner owner=new DirectCoopOwner(core,wire,s->{throw new AssertionError(s);});
            final int mode=cut;
            if(cut==1||cut==2)core.onArm=wire::close;
            if(cut==2||cut==3)core.armResult=false;
            boolean eligible=owner.startAndBind(()->{
                if(mode==0)wire.close();
                return true;
            });
            if(cut==1&&(eligible||!owner.retired()||core.disarms!=1||core.cleared))
                throw new AssertionError("known close during native arm admitted an owner or failed exact rollback");
            ok(core.armCalls==(cut==0?0:1));
            ok(cut==4?eligible&&!wire.closed():!eligible&&wire.closed());
            if(cut==1)owner.retire(true); // A retired attempt must not tear down anything twice.
            ok(core.disarms==(cut==1?1:0));
            ok(core.menuWrites==0&&core.publishes==0);
            if(cut==4){owner.pulse(1);ok(!owner.retired());owner.retire(true);ok(core.disarms==1&&core.cleared);}
        }
        System.out.println("PASS link close during native arm rolls back the exact owner before gameplay");
    }
    private static void closedDuringGameGrantNeverAnnouncesSuccess(){
        for(boolean initiator:new boolean[]{false,true}){
            Rig r=new Rig(true,true);
            Native guest=initiator?r.a:r.b;
            Wire route=initiator?r.x:r.y;
            DirectCoopOwner owner=initiator?r.A:r.B;
            verifyProfileClose(guest,route,r,owner,initiator);
        }
        Rig good=new Rig(true,true);
        good.grant();
        ok(!good.A.retired()&&!good.B.retired()&&good.a.profileCalls==1&&good.b.profileCalls==1);
        ok(good.aNotices.contains("Partida compartida: ambos aceptaron.")
                &&good.bNotices.contains("Partida compartida: ambos aceptaron."));
        System.out.println("PASS EOF during accepted game profile retires owner before announcing or sampling field");
    }
    private static void verifyProfileClose(Native guest,Wire route,Rig r,DirectCoopOwner owner,boolean initiator){
        final int[] counters=new int[2];
        guest.onProfile=()->{
            counters[0]=guest.samples;counters[1]=guest.publishes;
            route.close(); // EOF becomes known while native admits the accepted profile.
        };
        r.grant();
        ok(guest.profileCalls==1);
        requireNoGrantNotice(initiator?r.aNotices:r.bNotices,initiator);
        ok(owner.retired()&&guest.disarms==1&&guest.cleared);
        ok(guest.samples==counters[0]&&guest.publishes==counters[1]);
        owner.retire(true);
        ok(guest.disarms==1);
    }
    private static void requireNoGrantNotice(java.util.List<String> notices,boolean initiator){
        if(notices.contains("Partida compartida: ambos aceptaron."))
            throw new AssertionError("owner announced success after EOF during game profile, initiator="+initiator);
    }
    public static void main(String[] args){
        bindRollsBackAnAlreadyClosedRoute();
        closedDuringGameGrantNeverAnnouncesSuccess();
        freshOrderedSceneRefreshesChatInSamePulse();
        closeObservedInsideDrainRetiresTheField();
        backlogDoesNotRenewPresentation();
        stalePeerRevokesPostedTextWithFrozenGuest();
        frozenLocalFieldRevokesPostedText();
        postedTextCannotCrossMapScope();
        rapidPeerReturnStillRetiresPostedText();
        fastMapBoundaryIsPublished();
        alreadyRenderedCaptionExpiresWithFieldScope();
        replacedIncomingGamePrompt();
        reconnectWithRetainedOfferAndWithdrawal();
        Rig r=new Rig(true,true);
        // Syntactically chat-like content from an invited transport without play grant.
        r.y.incoming.add(ByteBuffer.allocate(23).putInt(0x47424301).putInt(2)
                .putShort((short)7).putInt(1).putInt(1).putInt(1).put((byte)65).array());
        r.ticks(3);ok(r.B.pollChatNotice()==null&&r.b.reads==0);
        r.grant();
        r.a.text(1);r.ticks(3);
        ok(r.x.sent==1&&r.a.acks==1&&hello(r.B.pollChatNotice())&&r.B.pollChatNotice()==null);
        r.y.incoming.add(r.x.last.clone());r.ticks(2);ok(r.B.pollChatNotice()==null);
        r.a.text(2);r.ticks(2);r.b.map=8;
        ok(r.B.pollChatNotice()==null);
        r.b.map=7;r.ticks(24);
        ok(r.B.pollChatNotice()==null);
        r.a.text(3);r.x.failNext=true;r.ticks(3);
        ok(r.A.retired()&&r.a.acks==2&&r.x.sent==2);
        r.ticks(5);ok(r.a.acks==2&&r.x.sent==2);
        for(boolean[] flags:new boolean[][]{{false,true},{true,false}}){
            Rig no=new Rig(flags[0],flags[1]);no.grant();no.a.text(1);
            byte[] attack=Arrays.copyOf(r.x.last,r.x.last.length);
            no.y.incoming.add(attack);no.ticks(5);
            ok(no.x.sent==0&&no.a.reads==0&&no.B.pollChatNotice()==null);
        }
        KeyboardOwnerTest.check();
        System.out.println("PASS owner chat grant/exact ABI/route/outbox/ACK/replay/load contrast");
    }
}
