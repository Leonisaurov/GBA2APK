package com.gitsnup.mgbaandroid;

import java.util.ArrayDeque;
import static com.gitsnup.mgbaandroid.DirectCableAttempt.Transport.*;

public final class PlayerRecoveryIngressTest {
    private static final class Core implements DirectLinkOwner.Core {
        long activeCore;
        int starts,cancels;
        boolean reject;
        public int begin(long c,long g,int r){activeCore=c;starts++;check(g==1&&r==0,"fresh native begin");return reject?0:1;}
        public boolean multi(long c){throw new AssertionError("must not tick core during admission");}
        public boolean peer(long c,long g,boolean m){throw new AssertionError("must not link remotely before render");}
        public int transfer(long c){throw new AssertionError("unexpected native work");}
        public boolean take(long c,long[] e){throw new AssertionError("unexpected native work");}
        public boolean accept(long c,long g,DirectLinkOwner.Packet p){throw new AssertionError("unexpected native accept");}
        public int work(long c,int k,int n,int[] p){throw new AssertionError("must not advance on attachment");}
        public void cancel(long c){cancels++;}
    }
    private static final class Channel implements DirectLinkOwner.Channel {
        boolean shut;
        int closes;
        public boolean send(DirectLinkOwner.Packet p){throw new AssertionError("no packet during activation");}
        public DirectLinkOwner.Packet poll(){throw new AssertionError("no poll during activation");}
        public boolean isClosed(){return shut;}
        public void close(){shut=true;closes++;}
    }
    private static final class Fixture {
        final Object activity=new Object();
        final Core core=new Core();
        final DirectLinkOwner owner=new DirectLinkOwner(core);
        final DirectCableAttempt attempts=new DirectCableAttempt();
        final ArrayDeque<Runnable> posted=new ArrayDeque<>();
        final SafeRecoveryWindow window;
        final PlayerRecoveryIngress ingress;
        Object activeActivity=activity;
        DirectLinkOwner activeOwner=owner;
        DirectCableAttempt.Transport activeTransport=WIFI;
        boolean foreground=true,permitted=true,capable=true,paused=true,acceptPost=true;
        long now=20,coreHandle=272,coreGeneration=6,lifecycle=7,capabilities=8,permission=9;
        Fixture(boolean sealed){
            window=SafeRecoveryWindow.open(2,5,10,500,"lab-session","accepted-peer",sealed,false,false,false);
            ingress=new PlayerRecoveryIngress(scope(),window,"lab-session","accepted-peer",0,3,5,
                    attempts,this::scope,()->now,r->acceptPost&&posted.add(r));
        }
        PlayerRecoveryIngress.Scope scope(){
            return new PlayerRecoveryIngress.Scope(activeActivity,activeOwner,coreHandle,coreGeneration,lifecycle,capabilities,
                    permission,activeTransport,foreground,capable,permitted,paused);
        }
        PlayerRecoveryIngress.Candidate candidate(Channel c){
            return candidate(c,"lab-session","accepted-peer",WIFI,0,true,true,3,5);
        }
        PlayerRecoveryIngress.Candidate candidate(Channel c,String session,String peer,DirectCableAttempt.Transport transport,
                int role,boolean auth,boolean idle,long epoch,long boundary){
            return new PlayerRecoveryIngress.Candidate(session,peer,epoch,boundary,transport,role,auth,idle,c);
        }
        void ownerStep(){check(posted.size()==1,"exactly one core-owner callback");posted.remove().run();}
        void denied(Channel c,String message){check(c.shut&&!owner.running()&&core.starts==0,message);}
    }
    private static void check(boolean good,String msg){if(!good)throw new AssertionError(msg);}
    private static void requireDecision(){
        Fixture f=new Fixture(true);
        Channel channel=new Channel();
        PlayerRecoveryIngress.Prompt prompt=f.ingress.offer(f.candidate(channel));
        check(prompt!=null&&f.posted.isEmpty()&&f.core.starts==0&&!channel.shut,"offer is not approval");
        check(f.ingress.offer(f.candidate(channel))==null&&!channel.shut,"duplicate cannot shut reviewed endpoint");
        Fixture different=new Fixture(true);
        check(!different.ingress.decide(prompt,true)&&different.posted.isEmpty(),"approval cannot move between owners");
        check(f.ingress.decide(prompt,true)&&!f.ingress.decide(prompt,true)&&f.core.starts==0,"winner only queues");
        check(!f.attempts.revoke(BLUETOOTH),"unrelated transport stop leaves Wi-Fi attempt intact");
        f.ownerStep();
        check(f.core.starts==1&&f.core.activeCore==272&&f.owner.running()&&!channel.shut,"owner starts exact cable once");
        check(f.ingress.offer(f.candidate(channel))==null&&!channel.shut&&f.owner.running(),
              "late duplicate reference must not destroy the newly active cable");
        Channel replay=new Channel();
        check(f.ingress.offer(f.candidate(replay))==null&&replay.shut&&f.core.starts==1,"no replay");
        f.owner.stop();
    }
    private static void invalidCandidates(){
        Fixture f=new Fixture(true);
        for(int i=0;i<8;i++){
            Channel c=new Channel();
            check(f.ingress.offer(f.candidate(c,i==0?"other-session":"lab-session",i==1?"other-peer":"accepted-peer",
                      i==2?BLUETOOTH:WIFI,i==3?1:0,i!=4,i!=5,i==6?4:3,i==7?6:5))==null,
                  "wrong session, peer, transport, role, authentication, idle, epoch or boundary");
            f.denied(c,"mismatch is refused without native work");
        }
        Channel valid=new Channel();
        check(f.ingress.decide(f.ingress.offer(f.candidate(valid)),true),"invalid invitations do not spend rightful seal");
        f.ownerStep();
        check(f.core.starts==1,"eligible exact request still permitted");
        f.owner.stop();
    }
    private static void changedScope(){
        for(int i=0;i<14;i++){
            Fixture f=new Fixture(true);
            Channel channel=new Channel();
            check(f.ingress.decide(f.ingress.offer(f.candidate(channel)),true),"approval enqueued");
            long replacement=0;
            switch(i){
                case 0: f.activeActivity=new Object();break;
                case 1: f.activeOwner=new DirectLinkOwner(new Core());break;
                case 2: ++f.coreHandle;break;
                case 3: ++f.coreGeneration;break;
                case 4: f.foreground=false;break;
                case 5: ++f.lifecycle;break; // went out/in: active again, token differs
                case 6: f.activeTransport=BLUETOOTH;break;
                case 7: f.capable=false;break;
                case 8: ++f.capabilities;break;
                case 9: f.permitted=false;break;
                case 10: ++f.permission;break; // they re-granted after revocation
                case 11: f.paused=false;break;
                case 12: check(f.attempts.revoke(WIFI),"same transport revoked");break;
                case 13:
                    check(f.attempts.revoke(WIFI),"old transport retired");
                    replacement=f.attempts.reserve(BLUETOOTH);break;
            }
            f.ownerStep();
            if(replacement!=0)check(f.attempts.current(replacement)&&f.attempts.starting(),
                                  "late old owner callback cannot clear a newer transport reservation");
            f.denied(channel,"owner detects stale scope case "+i);
            Channel retry=new Channel();
            check(f.ingress.offer(f.candidate(retry))==null&&retry.shut,"retired decision cannot be recycled");
        }
    }
    private static void rejectionAndExpiry(){
        for(int i=0;i<5;i++){
            Fixture f=new Fixture(i!=0);
            Channel c=new Channel();
            PlayerRecoveryIngress.Prompt prompt=f.ingress.offer(f.candidate(c));
            if(i==0)check(prompt==null,"no seal: no prompt");
            else if(i==1)check(!f.ingress.decide(prompt,false)&&f.posted.isEmpty(),"local decline closes");
            else if(i==4){
                f.acceptPost=false;
                check(!f.ingress.decide(prompt,true)&&f.posted.isEmpty()&&!f.attempts.starting(),
                      "owner queue failure closes grant without leaving reservation busy");
            }else{
                check(f.ingress.decide(prompt,true),"queued");
                if(i==2)f.now=510;else c.close();
                f.ownerStep();
            }
            f.denied(c,"unsealed, declined, expired, closed endpoint, or dead queue stays off");
        }
        Fixture f=new Fixture(true);
        f.core.reject=true;
        Channel c=new Channel();
        check(f.ingress.decide(f.ingress.offer(f.candidate(c)),true),"permission activates native attempt");
        f.ownerStep();
        check(f.core.starts==1&&c.shut&&!f.owner.running(),"native refusal closes endpoint");
        Channel retry=new Channel();
        check(f.ingress.offer(f.candidate(retry))==null&&retry.shut,"native rejection does not recycle grant");
    }
    private static void replacementCallbackCanFinishOnEitherSideOfNewStart(){
        for(boolean late : new boolean[]{false,true}){
            Fixture f=new Fixture(true);
            Channel old=new Channel(), fresh=new Channel();
            check(f.ingress.decide(f.ingress.offer(f.candidate(old)),true), "old Wi-Fi consent queued");
            check(f.attempts.revoke(WIFI), "replace Wi-Fi only");
            f.activeTransport=BLUETOOTH;
            // Separate fresh seal/decision, same Activity, owner and core generation.
            PlayerRecoveryIngress replacement=new PlayerRecoveryIngress(f.scope(),
                    SafeRecoveryWindow.open(2,5,10,500,"bt-session","bt-peer",true,false,false,false),
                    "bt-session","bt-peer",0,3,5,f.attempts,f::scope,()->f.now,f.posted::add);
            PlayerRecoveryIngress.Candidate request=f.candidate(fresh,"bt-session","bt-peer",
                    BLUETOOTH,0,true,true,3,5);
            check(replacement.decide(replacement.offer(request),true), "Bluetooth consent independently queued");
            check(f.posted.size()==2&&f.attempts.starting(), "both callbacks share the owner, new reservation pending");
            Runnable obsolete=f.posted.removeFirst(), newest=f.posted.removeFirst();
            if(late)newest.run();
            obsolete.run();
            check(old.closes==1&&fresh.closes==0, "obsolete callback closes only its own endpoint");
            if(!late){
                check(f.attempts.starting()&&f.core.starts==0,
                      "stale completion cannot unlock or start the replacement");
                newest.run();
            }
            check(!f.attempts.starting()&&f.owner.running()&&f.core.starts==1&&
                  f.core.activeCore==272&&f.core.cancels==0&&!fresh.shut,
                  "replacement stays live with exactly one begin in either order");
            f.owner.stop();
            check(fresh.closes==1&&old.closes==1&&f.core.cancels==1, "only current cable stops");
        }
    }
    public static void main(String[] args){
        requireDecision();invalidCandidates();changedScope();rejectionAndExpiry();replacementCallbackCanFinishOnEitherSideOfNewStart();
        System.out.println("PASS Player owner recovery activation: explicit choice, exact sealed scope, one native start, stale grants rejected, transport replacement preserved in both completion orders");
    }
}
