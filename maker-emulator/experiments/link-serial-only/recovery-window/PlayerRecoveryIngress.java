package com.gitsnup.mgbaandroid;

import java.util.function.Predicate;
import java.util.function.LongSupplier;
import java.util.function.Supplier;

/** Host-only proposal for a separate Player recovery entry. Never called by DirectActivity. */
final class PlayerRecoveryIngress {
    static final class Scope {
        final Object activity;
        final DirectLinkOwner owner;
        final long core,coreGeneration,lifecycle,capabilityRevision,permissionRevision;
        final DirectCableAttempt.Transport transport;
        final boolean foreground,capable,permitted,paused;
        Scope(Object activity,DirectLinkOwner owner,long core,long coreGeneration,long lifecycle,long capabilityRevision,
              long permissionRevision,DirectCableAttempt.Transport transport,boolean foreground,boolean capable,
              boolean permitted,boolean paused){
            this.activity=activity;this.owner=owner;this.core=core;this.coreGeneration=coreGeneration;
            this.lifecycle=lifecycle;this.capabilityRevision=capabilityRevision;this.permissionRevision=permissionRevision;
            this.transport=transport;this.foreground=foreground;this.capable=capable;this.permitted=permitted;this.paused=paused;
        }
        boolean matches(Scope expected){
            return foreground&&capable&&permitted&&paused&&core!=0&&activity==expected.activity&&owner==expected.owner&&
                   core==expected.core&&coreGeneration==expected.coreGeneration&&lifecycle==expected.lifecycle&&
                   capabilityRevision==expected.capabilityRevision&&permissionRevision==expected.permissionRevision&&
                   transport==expected.transport;
        }
    }
    static final class Candidate {
        final String session,peer;
        final long epoch,boundary;
        final DirectCableAttempt.Transport transport;
        final int role;
        final boolean authenticated,idle;
        final DirectLinkOwner.Channel channel;
        Candidate(String session,String peer,long epoch,long boundary,DirectCableAttempt.Transport transport,
                  int role,boolean authenticated,boolean idle,DirectLinkOwner.Channel channel){
            this.session=session;this.peer=peer;this.epoch=epoch;this.boundary=boundary;this.transport=transport;
            this.role=role;this.authenticated=authenticated;this.idle=idle;this.channel=channel;
        }
    }
    static final class Prompt {
        final Candidate peer;
        private boolean chosen;
        private Prompt(Candidate peer){this.peer=peer;}
    }
    private final Scope sealedScope;
    private final SafeRecoveryWindow seal;
    private final String session,peer;
    private final int role;
    private final long epoch,boundary;
    private final DirectCableAttempt attempt;
    private final Supplier<Scope> current;
    private final LongSupplier clock;
    private final Predicate<Runnable> queue;
    private Prompt pending;
    private DirectLinkOwner.Channel admittedChannel;
    private boolean retired;

    PlayerRecoveryIngress(Scope sealedScope,SafeRecoveryWindow seal,String session,String peer,int role,long epoch,
            long boundary,DirectCableAttempt attempt,Supplier<Scope> current,LongSupplier clock,Predicate<Runnable> queue){
        this.sealedScope=sealedScope;this.seal=seal;this.session=session;this.peer=peer;this.role=role;
        this.epoch=epoch;this.boundary=boundary;this.attempt=attempt;this.current=current;this.clock=clock;this.queue=queue;
    }
    private boolean exact(Candidate c){
        return c.channel!=null&&!c.channel.isClosed()&&c.authenticated&&c.idle&&c.role==role&&c.epoch==epoch&&
               c.boundary==boundary&&c.transport==sealedScope.transport&&session.equals(c.session)&&peer.equals(c.peer);
    }
    private boolean local(){
        Scope now=current.get();
        return now!=null&&now.matches(sealedScope)&&!sealedScope.owner.running();
    }
    private void retire(){
        retired=true;seal.cancel();
        if(pending!=null)pending.peer.channel.close();
        pending=null;
    }
    /** Model the authenticated panel: this only prepares a prompt and does not reserve an owner task. */
    synchronized Prompt offer(Candidate c){
        if(c==null)return null;
        // An alias of the channel already awaiting this exact choice is not
        // an independent endpoint; a duplicate may not close the live prompt.
        if(c.channel!=null&&(c.channel==admittedChannel||pending!=null&&pending.peer.channel==c.channel))return null;
        if(retired||seal==null||pending!=null||!exact(c)||!local()||attempt.starting()){
            if(c.channel!=null)c.channel.close();
            return null;
        }
        pending=new Prompt(c);
        return pending;
    }
    /** UI action, not a value in a peer packet or the fact that Link was enabled previously. */
    synchronized void cancel(){
        if(!retired&&seal!=null)retire();
    }
    synchronized boolean decide(Prompt prompt,boolean allow){
        if(prompt==null||prompt!=pending||prompt.chosen||retired)return false;
        if(!allow||!local()||!exact(prompt.peer)||attempt.starting()){
            retire();return false;
        }
        prompt.chosen=true;
        long reservation=attempt.reserve(prompt.peer.transport);
        if(!queue.test(()->onOwner(prompt,reservation))){
            attempt.complete(reservation);
            retire();return false;
        }
        return true;
    }
    private synchronized void onOwner(Prompt prompt,long reservation){
        try{
            if(retired||pending!=prompt)return;
            if(!attempt.current(reservation)||!local()||!exact(prompt.peer)){retire();return;}
            Candidate c=prompt.peer;
            if(seal.fresh(clock.getAsLong(),c.epoch,c.boundary,c.session,c.peer,c.authenticated,prompt.chosen,true,c.idle)!=
                    SafeRecoveryWindow.Result.NEW_CLEAN_EPOCH){retire();return;}
            pending=null;
            retired=true; // This token is gone even if native begin rejects.
            if(sealedScope.owner.start(sealedScope.core,role,c.channel))admittedChannel=c.channel;
            else c.channel.close();
        }finally{attempt.complete(reservation);}
    }
}
