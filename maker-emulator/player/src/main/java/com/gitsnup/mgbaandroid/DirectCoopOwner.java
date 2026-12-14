package com.gitsnup.mgbaandroid;

import java.io.IOException;
import com.gba2apk.coop.CoopProfile.VerifiedCoopProfile;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;

/** No network path has access to Core. Only this owner and its typed guest replies can drive it. */
final class DirectCoopOwner {
    interface Core {
        default boolean exactChatProfile(){return false;}
        /** Native stage read from the signed bound guest; -1 means unavailable. */
        default int keyboardStage(){return -1;}
        default byte[] confirmedText(){return null;}
        default boolean ackText(long epoch,long ticket){return false;}
        boolean arm();
        long[] menuPoll();
        int nextTicket();
        boolean menuWrite(int kind,int ticket,int frames);
        byte[] localName(int ticket,int choice);
        boolean profile(int ticket,int choice,byte[] name,int look);
        long[] sample();
        boolean publish(long epoch,long sender,int commit,int seq,int map,int x,int y,int flags);
        void disarm(boolean clear);
    }
    interface Link extends DirectCoopConsent.Send {
        default boolean chatCapable(){return false;}
        /** Distinct mutually negotiated keyboard-lease wire version, never implied by legacy chat. */
        default boolean busyCapable(){return false;}
        default long busyEpoch(){return 0;}
        boolean host();
        boolean closed();
        byte[] poll();
        void close();
    }
    interface Notice {void event(String message);}
    private final Thread owner=Thread.currentThread();
    private final Core core;
    private final Link link;
    private final Notice notice;
    private final DirectCoopConsent protocol;
    private final long epoch,sender;
    private final DirectCoopChat chat=new DirectCoopChat();
    private final DirectCoopKeyboardLease keyboard=new DirectCoopKeyboardLease();
    private long adjacentAt=-1,adjacentPeer;
    private int adjacentMap=-1;
    private void keyboardScenes(){
        DirectCoopConsent.Scene peer=protocol.scene();
        keyboard.scenes(sequence,peer==null?0:peer.seq);
    }
    private boolean recentKeyboardContact(long now,DirectCoopConsent.Scene peer){
        return peer!=null&&adjacentAt>=0&&now-adjacentAt<250&&
                now-lastRemoteAt<250&&adjacentMap==peer.map&&adjacentPeer==peer.seq;
    }
    private void observeKeyboard(long now,boolean fresh)throws IOException{
        if(!link.busyCapable()||!link.chatCapable()||!core.exactChatProfile()||!protocol.allowed()||!profiled)return;
        int stage=core.keyboardStage();
        if(stage<0){if(keyboard.localPaused())throw new IOException("lost exact keyboard evidence");return;}
        long[] row=core.sample();
        boolean field=row!=null&&row.length==8&&row[1]==epoch&&(row[3]&9)==9;
        DirectCoopConsent.Scene peer=protocol.scene();
        boolean freshPeer=peer!=null&&now-lastRemoteAt<250;
        boolean contact=field&&freshPeer&&row[4]==peer.map
            &&Math.abs(row[5]-peer.x)+Math.abs(row[6]-peer.y)==1;
        if(stage==4){
            // The native Hablar stage attests the input/facing. Its field
            // scene may already be hidden: only then use preceding contact.
            // A live different tile or map invalidates that evidence.
            boolean preceding=!field&&recentKeyboardContact(now,peer);
            if(fresh&&field){
                if(contact){adjacentAt=now;adjacentMap=peer.map;adjacentPeer=peer.seq;}
                else{adjacentAt=-1;adjacentMap=-1;}
            }
            keyboard.localStage(stage,fresh&&(contact||preceding),false,link);
        }else{
            keyboard.localStage(stage,false,fresh&&field,link);
            if(fresh&&!keyboard.blocksVisualOrText()&&contact){
                adjacentAt=now;adjacentMap=peer.map;adjacentPeer=peer.seq;
            }
            else if(stage!=5&&(!contact||!freshPeer)){adjacentAt=-1;adjacentMap=-1;}
        }
    }
    private long claimedText,lastNow;
    private int publishedMap=-1;
    private boolean chatAllowed(){
        return !retired&&!link.closed()&&core.exactChatProfile()&&link.chatCapable()&&
                protocol.allowed()&&profiled&&!keyboard.blocksVisualOrText()&&lastNow-lastRemoteAt<2500;
    }
    private void chatContext(long[] sample){
        DirectCoopConsent.Scene other=protocol.scene();
        int local=sample!=null&&sample.length==8&&sample[1]==epoch&&(sample[3]&9)==9
                ?(int)sample[4]:-1;
        chat.context(protocol.grant(),local,other==null?-1:other.map,sequence,other==null?0:other.seq,
                chatAllowed()&&local>=0&&local==publishedMap);
    }
    DirectCoopChat.Receipt pollChatNotice(){
        checkOwner();
        if(!chatAllowed())return null;
        chatContext(core.sample());
        return chat.poll();
    }
    private void emitConfirmedChat(long[] sample)throws IOException{
        if(!chatAllowed())return;
        chatContext(sample);
        DirectCoopChat.Scope scope=chat.gestureScope();
        if(scope==null)return;
        byte[] row=core.confirmedText();
        if(row==null)return;
        try{
            if(row.length<9||row.length>20)throw new IOException("invalid confirmed outbox");
            java.nio.ByteBuffer r=java.nio.ByteBuffer.wrap(row).order(java.nio.ByteOrder.LITTLE_ENDIAN);
            long e=Integer.toUnsignedLong(r.getInt()),t=Integer.toUnsignedLong(r.getInt());
            if(e!=epoch||t<=claimedText)return;
            claimedText=t;
            for(int i=8;i<row.length;i++)if(row[i]<32||row[i]>126)throw new IOException("invalid outbox text");
            String text=new String(row,8,row.length-8,StandardCharsets.US_ASCII);
            if(!chat.sendExplicit(scope,text,link::send))throw new IOException("confirmed outbox denied");
            if(link.closed()||!core.ackText(e,t))throw new IOException("outbox ACK denied");
        }finally{java.util.Arrays.fill(row,(byte)0);}
    }
    private int ticket,menuKind,menuLease,menuWrittenKind,menuWrittenTicket,decisionTicket,decision;
    private long prevHeartbeat=-1,heartbeatSeenAt,lastWrite=-6,lastRemoteAt;
    private int freshCount,commit;
    private long clock,sequence,delivered,seenRemote;
    private boolean profiled,retired;
    private volatile int withdrawableTicket;
    private static final SecureRandom RANDOM=new SecureRandom();
    DirectCoopOwner(Core core,Link link,Notice notice){
        this.core=core;this.link=link;this.notice=notice;
        long nonce;do{nonce=Integer.toUnsignedLong(RANDOM.nextInt());}while(nonce==0);
        epoch=nonce;sender=nonce==0xffffffffL?1:nonce+1;
        protocol=new DirectCoopConsent(link.host(),this::identity,link);
    }
    private DirectCoopConsent.Identity identity(){
        byte[] local=core.localName(decisionTicket,decision);
        if(local==null||local.length!=9)throw new IllegalStateException("native decision no longer attested");
        int n=0;while(n<8&&local[n]!=0)n++;
        return DirectCoopConsent.Identity.local(new String(local,0,n,StandardCharsets.US_ASCII),local[8]&255);
    }
    private void checkOwner(){if(owner!=Thread.currentThread())throw new IllegalStateException("not emulation owner");}
    boolean bind(){checkOwner();return core.arm();}
    boolean startAndBind(java.util.function.BooleanSupplier start){
        checkOwner();
        boolean bound=false;
        try{
            // A verified socket may have closed while Activity queued this callback.
            // Do not arm the core on a failed transport startup.
            if(!start.getAsBoolean()||link.closed()||!core.arm())return false;
            // Native admission can overlap the transport reader observing EOF.
            // Roll back this arm before Activity can expose the owner or its UI.
            if(link.closed()){retire(false);return false;}
            bound=true;
            return true;
        }finally{if(!bound&&!retired)link.close();}
    }
    private void newMenu(int kind,int frames,long heartbeat,long retainedReply)throws IOException{
        // Guest replies outlive a TLS session. Never publish a ticket already present in guest reply.
        int next=core.nextTicket();
        if(next<=ticket||next<=retainedReply||next>65535)throw new IOException("UI ticket exhaustion or replay; restart game");
        ticket=next;menuKind=kind;menuLease=frames;
        menuExpire=heartbeat+frames;
    }
    private long menuExpire,menuWrittenGrant;
    int pendingWithdrawalTicket(){return withdrawableTicket;}
    private void refreshWithdrawableTicket(){
        withdrawableTicket=!retired&&!link.closed()&&protocol.status()==DirectCoopConsent.OUTGOING?decisionTicket:0;
    }
    boolean withdraw(int expected,long now){
        checkOwner();
        return expected>0&&decisionTicket==expected&&withdrawOutgoing(now);
    }
    /** Owner-thread command for an explicit request withdrawal. A grant is not a request. */
    private boolean withdrawOutgoing(long now){
        checkOwner();
        if(retired||link.closed()||protocol.status()!=DirectCoopConsent.OUTGOING)return false;
        try{
            if(!protocol.withdraw(now))return false;
            menuKind=0;decisionTicket=decision=0;
            notice.event("Retiraste tu invitación de partida.");
            return true;
        }catch(IOException|IllegalArgumentException|IllegalStateException denied){
            retire(false);notice.event("Co‑op desconectado.");return false;
        }finally{refreshWithdrawableTicket();}
    }

    void pulse(long now){
        checkOwner();
        if(retired)return;
        try{advance(now);}
        catch(IOException|IllegalArgumentException|IllegalStateException denied){retire(false);notice.event("Co‑op desconectado.");}
        finally{refreshWithdrawableTicket();}
    }
    private void advance(long now)throws IOException{
        long[] m=core.menuPoll();
        if(m==null||m.length!=4||m[0]<prevHeartbeat){retire(false);return;}
        clock++;
        boolean fresh=m[0]>0&&m[0]>prevHeartbeat;
        if(fresh){prevHeartbeat=m[0];heartbeatSeenAt=clock;freshCount++;}
        if(link.closed()){retire(fresh);return;}
        boolean wasPaused=keyboard.paused(),wasLocalPaused=keyboard.localPaused();
        lastNow=now;
        int before=protocol.status();
        protocol.tick(now);
        keyboard.configure(link.busyCapable()&&link.chatCapable()&&core.exactChatProfile()&&profiled&&protocol.allowed(),
                protocol.grant(),link.busyEpoch(),now);
        keyboardScenes();
        if(keyboard.failed()){retire(false);return;}
        observeKeyboard(now,fresh);
        for(int i=0;i<4;i++){
            byte[] data=link.poll();
            // Reader can observe EOF while this pulse is draining input.
            // A known closed route no longer grants menu, chat or core work.
            if(link.closed()){retire(fresh);return;}
            if(data==null)break;
            if(data.length>0&&data[0]==0x47){
                if(!link.chatCapable())throw new IOException("unnegotiated chat frame");
                if(chatAllowed()){
                    chatContext(core.sample());
                    chat.receive(data,now);
                }
            }else if(data.length>0&&Byte.toUnsignedInt(data[0])==DirectCoopKeyboardLease.LEAD){
                keyboard.receive(data,recentKeyboardContact(now,protocol.scene()));
            }else if(data.length==0||data[0]!=3||!keyboard.paused()){
                DirectCoopConsent.Scene previousScene=protocol.scene();
                protocol.receive(data,now);
                DirectCoopConsent.Scene update=protocol.scene();
                // A valid ordered scene can arrive immediately before text in
                // this drain. Refresh at acceptance, never for stale/replayed frames.
                if(profiled&&update!=null&&update.seq>seenRemote){
                    // A stationary heartbeat can be queued just before START.
                    // Preserve the exact same interaction point without extending
                    // its original age or promoting changed coordinates/flags.
                    if(recentKeyboardContact(now,previousScene)&&previousScene.map==update.map
                            &&previousScene.x==update.x&&previousScene.y==update.y&&previousScene.flags==update.flags)
                        adjacentPeer=update.seq;
                    seenRemote=update.seq;lastRemoteAt=now;
                }
                if(previousScene!=null&&update!=null&&previousScene.map!=update.map&&profiled&&link.chatCapable()){
                    // Ordered updates may leave and re-enter the same map in this
                    // single pulse, so revoke presentation at the actual boundary.
                    chatContext(core.sample());
                }
                // A resumed scene and following chat can arrive in the same
                // pump; advance the field barrier before handling that chat.
                keyboardScenes();
            }
        }
        if(link.closed()){retire(fresh);return;}
        if(before!=protocol.status()&&protocol.status()==DirectCoopConsent.IDLE){
            menuKind=0;decisionTicket=decision=0;
            notice.event("La invitación de partida se cerró.");
        }
        if(profiled&&!protocol.allowed()){retire(fresh);return;}
        if(wasPaused&&!keyboard.paused()){
            lastRemoteAt=now;lastWrite=clock;
        }
        if(wasLocalPaused&&!keyboard.localPaused())heartbeatSeenAt=clock;
        // A posted receipt has its own scope fence: revoke it at the same
        // freshness cutoff as new chat, even without a fresh guest heartbeat.
        if(!chatAllowed())chatContext(null);
        else if(!fresh&&chat.hasOpenScope()){
            // A guest transition can leave the field before its next menu
            // heartbeat. Retire posted captions using the current field
            // sample without publishing movement or reading its outbox.
            chatContext(core.sample());
        }
        if(clock-heartbeatSeenAt>=120&&!keyboard.localPaused()){retire(false);return;}
        if(keyboard.paused())return; // No ordinary position traffic or text while typing.
        if(!fresh||freshCount<2)return;
        if(menuWrittenKind!=0&&m[2]==menuWrittenTicket&&m[3]!=0){
            int was=menuWrittenKind, action=(int)m[3], used=menuWrittenTicket;
            long grantShown=menuWrittenGrant;
            menuWrittenGrant=0;
            menuKind=0;menuWrittenKind=0;menuWrittenTicket=0;
            if(!core.menuWrite(0,0,0))throw new IOException("could not deassert consumed UI ticket");
            if(was==2&&action==4&&protocol.status()==DirectCoopConsent.IDLE){
                decisionTicket=used;decision=4;protocol.offer(now);
                notice.event("Invitación enviada. Esperando al otro jugador.");
            }else if(was==1&&protocol.status()==DirectCoopConsent.INCOMING&&grantShown==protocol.grant()){
                // CANCEL + REQUEST can leave the final status unchanged within one owner pulse.
                // The consumed ticket must still refer to the exact invitation shown.
                if(action<1||action>3)throw new IOException("unexpected incoming menu reply");
                decisionTicket=action==1?used:0;decision=action==1?1:0;
                protocol.respond(action==1,now);
                if(action==2)notice.event("Invitación de partida rechazada.");
                else if(action==3)notice.event("La invitación se cerró sin respuesta.");
            }
            return;
        }
        int state=protocol.status();
        if(state==DirectCoopConsent.INCOMING){
            if(menuKind!=1||menuWrittenGrant!=protocol.grant()){
                int frames=(int)Math.min(1800,Math.max(1,protocol.timeLeft(now)*60/1000));
                newMenu(1,frames,m[0],m[2]);
            }
        }else if(state==DirectCoopConsent.IDLE){
            if(menuKind!=2||m[0]+2>=menuExpire)newMenu(2,1800,m[0],m[2]);
        }else menuKind=0;
        int want=menuKind==0?0:ticket;
        if(menuWrittenKind!=menuKind||menuWrittenTicket!=want){
            if(!core.menuWrite(menuKind,want,menuKind==0?0:menuLease))throw new IOException("could not apply anonymous menu control");
            menuWrittenKind=menuKind;menuWrittenTicket=want;
            menuWrittenGrant=menuKind==1?protocol.grant():0;
        }
        if(!protocol.allowed())return;
        if(!profiled){
            DirectCoopConsent.Identity remote=protocol.remote();
            if(!core.profile(decisionTicket,decision,remote.nativeName(),remote.look))throw new IOException("guest identity admission refused");
            // The transport reader can observe EOF during native admission.
            // Retire the fresh guest profile without announcing a playable field.
            if(link.closed()){retire(fresh);return;}
            profiled=true;lastRemoteAt=now;
            notice.event("Partida compartida: ambos aceptaron.");
        }
        DirectCoopConsent.Scene remote=protocol.scene();
        if(remote!=null&&remote.seq>seenRemote){seenRemote=remote.seq;lastRemoteAt=now;}
        if(now-lastRemoteAt>=2500){retire(true);return;}
        long[] s=core.sample();
        if(s==null||s.length!=8){retire(false);return;}
        if(s[1]!=0&&s[1]!=epoch){retire(false);return;}
        boolean active=(s[3]&1)!=0;
        int currentMap=(int)s[4];
        // Throttle ordinary movement, not an observed map boundary. If the
        // peer exits and returns between periodic updates, both transitions
        // must still reach the remote owner in order.
        if(active&&(clock%6==0||publishedMap>=0&&currentMap!=publishedMap)){
            if(sequence==DirectCoopConsent.U32)throw new IOException("presence overflow");
            link.send(protocol.publish(new DirectCoopConsent.Scene(++sequence,currentMap,(int)s[5],(int)s[6],((int)s[3]>>>1)&3)));
            publishedMap=currentMap;
        }
        keyboardScenes();
        emitConfirmedChat(s);
        if(keyboard.blocksVisualOrText()||clock-lastWrite<6||!active||remote==null)return;
        if(commit==0){
            if(s[7]!=1||s[1]!=0||s[2]!=0||(s[3]&8)!=0)throw new IOException("not idle");
            if(link.closed()||!core.publish(epoch,sender,1,0,1,0,0,0))throw new IOException("HELLO declined");
        }else{
            if(s[1]!=epoch||s[2]!=commit||(s[3]&8)==0){
                if(clock-lastWrite>=120)throw new IOException("HELLO ACK missing");
                return;
            }
            if(remote.seq<=delivered)return;
            if(commit==65536||link.closed()||!core.publish(epoch,sender,commit+1,commit,remote.map,remote.x,remote.y,remote.flags))
                throw new IOException("presence write declined");
            delivered=remote.seq;
        }
        commit++;lastWrite=clock;
    }
    void retire(boolean clear){
        checkOwner();
        if(retired)return;retired=true;withdrawableTicket=0;
        keyboard.close();
        chat.close();
        try{core.disarm(clear);}finally{link.close();}
    }
    boolean retired(){return retired;}
    static Core nativeCore(long c,VerifiedCoopProfile profile){
        return new Core(){
            public boolean exactChatProfile(){return profile!=null&&profile.abi()==7;}
            public boolean arm(){
                try{
                    if(profile==null)return false;
                    if(exactChatProfile())return DirectCoopNative.armChat(c,profile.romSha256(),profile.romSize());
                    return profile.abi()==4&&DirectCoopNative.arm(c,profile.romSha256(),profile.romSize());
                }catch(UnsatisfiedLinkError off){return false;}
            }
            public int keyboardStage(){
                if(!exactChatProfile())return -1;
                long[] row=DirectCoopNative.chatContact(c);
                return row!=null&&row.length==2&&row[0]>=0&&row[0]<=8?(int)row[0]:-1;
            }
            public byte[] confirmedText(){return exactChatProfile()?DirectCoopNative.confirmedText(c):null;}
            public boolean ackText(long e,long t){return exactChatProfile()&&DirectCoopNative.ackText(c,e,t);}
            public long[] menuPoll(){return DirectCoopNative.menuPoll(c);}
            public int nextTicket(){return DirectCoopNative.nextTicket(c);}
            public boolean menuWrite(int k,int t,int f){return DirectCoopNative.menuWrite(c,k,t,f);}
            public byte[] localName(int t,int d){return DirectCoopNative.localName(c,t,d);}
            public boolean profile(int t,int d,byte[] n,int l){return DirectCoopNative.profile(c,t,d,n,l);}
            public long[] sample(){return DirectCoopNative.sample(c);}
            public boolean publish(long e,long s,int c0,int n,int m,int x,int y,int f){return DirectCoopNative.publish(c,e,s,c0,n,m,x,y,f);}
            public void disarm(boolean b){DirectCoopNative.disarm(c,b);}
        };
    }
}
