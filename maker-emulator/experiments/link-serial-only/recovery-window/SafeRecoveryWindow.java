package com.gitsnup.mgbaandroid;

/** Pure owner policy. All identities must be checked by a future authenticated transport. */
final class SafeRecoveryWindow {
    enum Result { NEW_CLEAN_EPOCH, REFUSED, EXPIRED }
    private final long oldEpoch,sealedBoundary,opened,expires;
    private final String session,peer;
    private boolean spent;
    private SafeRecoveryWindow(long oldEpoch,long sealedBoundary,long opened,long expires,String session,String peer){
        this.oldEpoch=oldEpoch;this.sealedBoundary=sealedBoundary;this.opened=opened;this.expires=expires;
        this.session=session;this.peer=peer;
    }
    /**
     * A bilateral boundary only describes a non-active point on the old socket.
     * A locally submitted READY, queues with work, or subsequent core work do not seal it.
     */
    static SafeRecoveryWindow open(long epoch,long boundary,long now,long windowMs,String session,String peer,
            boolean bothSealed,boolean transferPending,boolean queuedEvents,boolean advancedAfterSeal){
        if(epoch<=0||epoch==Long.MAX_VALUE||boundary<0||now<0||windowMs<=0||windowMs>5000||
           now>Long.MAX_VALUE-windowMs||session==null||session.isEmpty()||peer==null||peer.isEmpty()||
           !bothSealed||transferPending||queuedEvents||advancedAfterSeal)return null;
        return new SafeRecoveryWindow(epoch,boundary,now,now+windowMs,session,peer);
    }
    /** Only authorizes a new empty epoch, never continuation/replay of the prior transport. */
    synchronized Result fresh(long now,long newEpoch,long remoteBoundary,String session,String peer,
                 boolean newlyAuthenticated,boolean freshApproval,boolean stillPaused,boolean peerIdle){
        if(spent)return Result.REFUSED;
        if(now<opened||now>=expires){spent=true;return Result.EXPIRED;}
        // A network impostor cannot consume this attempt. Once the authorized
        // peer confirms or disagrees the old lease is permanently retired.
        if(!newlyAuthenticated || !this.session.equals(session)||!this.peer.equals(peer))return Result.REFUSED;
        spent=true;
        return newEpoch==oldEpoch+1 && remoteBoundary==sealedBoundary &&
            freshApproval && stillPaused && peerIdle?Result.NEW_CLEAN_EPOCH:Result.REFUSED;
    }
    synchronized void cancel(){spent=true;}
}
