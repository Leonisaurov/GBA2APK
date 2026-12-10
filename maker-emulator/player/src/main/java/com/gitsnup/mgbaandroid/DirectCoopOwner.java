package com.gitsnup.mgbaandroid;

import java.io.IOException;
import com.gba2apk.coop.CoopProfile.VerifiedCoopProfile;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;

/** No network path has access to Core. Only this owner and its typed guest replies can drive it. */
final class DirectCoopOwner {
    interface Core {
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
            bound=start.getAsBoolean()&&!link.closed()&&core.arm();
            return bound;
        }finally{if(!bound)link.close();}
    }
    private void newMenu(int kind,int frames,long heartbeat,long retainedReply)throws IOException{
        // Guest replies outlive a TLS session. Never publish a ticket already present in guest reply.
        int next=core.nextTicket();
        if(next<=ticket||next<=retainedReply||next>65535)throw new IOException("UI ticket exhaustion or replay; restart game");
        ticket=next;menuKind=kind;menuLease=frames;
        menuExpire=heartbeat+frames;
    }
    private long menuExpire;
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
        if(clock-heartbeatSeenAt>=120){retire(false);return;}
        int before=protocol.status();
        protocol.tick(now);
        for(int i=0;i<4;i++){byte[] data=link.poll();if(data==null)break;protocol.receive(data,now);}
        if(before!=protocol.status()&&protocol.status()==DirectCoopConsent.IDLE){
            menuKind=0;decisionTicket=decision=0;
            notice.event("La invitación de partida se cerró.");
        }
        if(profiled&&!protocol.allowed()){retire(fresh);return;}
        if(!fresh||freshCount<2)return;
        if(menuWrittenKind!=0&&m[2]==menuWrittenTicket&&m[3]!=0){
            int was=menuWrittenKind, action=(int)m[3], used=menuWrittenTicket;
            menuKind=0;menuWrittenKind=0;menuWrittenTicket=0;
            if(!core.menuWrite(0,0,0))throw new IOException("could not deassert consumed UI ticket");
            if(was==2&&action==4&&protocol.status()==DirectCoopConsent.IDLE){
                decisionTicket=used;decision=4;protocol.offer(now);
                notice.event("Invitación enviada. Esperando al otro jugador.");
            }else if(was==1&&protocol.status()==DirectCoopConsent.INCOMING){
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
            if(menuKind!=1){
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
        }
        if(!protocol.allowed())return;
        if(!profiled){
            DirectCoopConsent.Identity remote=protocol.remote();
            if(!core.profile(decisionTicket,decision,remote.nativeName(),remote.look))throw new IOException("guest identity admission refused");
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
        if(clock%6==0&&active){
            if(sequence==DirectCoopConsent.U32)throw new IOException("presence overflow");
            link.send(protocol.publish(new DirectCoopConsent.Scene(++sequence,(int)s[4],(int)s[5],(int)s[6],((int)s[3]>>>1)&3)));
        }
        if(clock-lastWrite<6||!active||remote==null)return;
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
        try{core.disarm(clear);}finally{link.close();}
    }
    boolean retired(){return retired;}
    static Core nativeCore(long c,VerifiedCoopProfile profile){
        return new Core(){
            public boolean arm(){try{return profile!=null&&profile.abi()==4&&DirectCoopNative.arm(c,profile.romSha256(),profile.romSize());}catch(UnsatisfiedLinkError off){return false;}}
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
