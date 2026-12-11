package com.gitsnup.mgbaandroid;

import java.security.MessageDigest;
import java.util.Arrays;

/**
 * Experiment-only contract. Intentionally no save, restore, peer write, or native game step.
 * One instance per already independently approved invitation; application owner-thread only.
 */
final class OwnerGate {
    enum State { EMPTY, LOCKED, READY, CONSUMED, FENCED }

    /** Populated only after a future exact battle profile and a distinct mutual transport negotiation. */
    static final class Scope {
        final long grant,session;
        private final byte[] profile;

        Scope(long grant,long session,byte[] profile) {
            if(grant<=0||session==0||profile==null||profile.length!=32)
                throw new IllegalArgumentException("unbound battle scope");
            this.grant=grant;this.session=session;this.profile=profile.clone();
        }

        boolean exact(Scope other) {
            return other!=null&&grant==other.grant&&session==other.session&&MessageDigest.isEqual(profile,other.profile);
        }
    }

    static final class Word {
        final Scope scope;
        final int round,role,phase;
        private final byte[] hash;

        Word(Scope scope,int round,int role,int phase,byte[] hash) {
            if(scope==null||round<1||round>65535||role<0||role>1||phase!=2||
                    hash==null||hash.length!=32)throw new IllegalArgumentException("not a typed committed checkpoint");
            this.scope=scope;this.round=round;this.role=role;this.phase=phase;this.hash=hash.clone();
        }

        boolean matches(Word other) {
            return other!=null&&scope.exact(other.scope)&&round==other.round&&phase==other.phase&&
                    role!=other.role&&MessageDigest.isEqual(hash,other.hash);
        }
    }

    private final Thread owner=Thread.currentThread();
    private final Scope scope;
    private final int role;
    private State state=State.EMPTY;
    private Word observed;
    OwnerGate(Scope scope,int role) {
        if(scope==null||role<0||role>1)throw new IllegalArgumentException("unbound battle scope");
        this.scope=scope;this.role=role;
    }
    private void thread(){if(Thread.currentThread()!=owner)throw new IllegalStateException("owner-thread only");}
    State state(){thread();return state;}

    boolean begin(long liveGrant,boolean ownerAdmitted,boolean localExplicitBattleApproval,Word nativeWitness) {
        thread();
        if(state!=State.EMPTY||!ownerAdmitted||!localExplicitBattleApproval||liveGrant!=scope.grant||
                nativeWitness==null||role!=nativeWitness.role||!scope.exact(nativeWitness.scope))return false;
        observed=new Word(nativeWitness.scope,nativeWitness.round,nativeWitness.role,nativeWitness.phase,nativeWitness.hash);
        state=State.LOCKED;return true;
    }

    boolean peer(Word witness,boolean peerExplicitBattleApproval) {
        thread();
        if(state!=State.LOCKED)return false;
        if(witness==null||!peerExplicitBattleApproval||!observed.matches(witness)){
            disconnect();
            return false;
        }
        state=State.READY;
        return true;
    }

    /** Evidence-only claim. Not a command to continue the CPU or consume a player turn. */
    boolean claimReady(boolean sameLiveScope,boolean nativeStillAtCheckpoint) {
        thread();
        if(!sameLiveScope||!nativeStillAtCheckpoint){disconnect();return false;}
        if(state!=State.READY)return false;
        state=State.CONSUMED;
        return true;
    }

    void disconnect() {
        thread();
        if(observed!=null)Arrays.fill(observed.hash,(byte)0);
        observed=null;
        state=State.FENCED;
    }
}
