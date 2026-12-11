package com.gitsnup.mgbaandroid;

import java.security.MessageDigest;

/** Host experiment only. No ABI, socket, native or persistent method is exposed. */
final class FrameFence {
    interface Pump {
        boolean live();
        Peer poll();
    }
    interface GuestReadback {
        boolean exact(Round expected);
    }
    static final class Round {
        final long session, grant;
        final int turn, role;
        private final byte[] digest;
        Round(long session,long grant,int turn,int role,byte[] digest) {
            if(session==0||grant<=0||turn<=0||role<0||role>1||digest==null||digest.length!=32)
                throw new IllegalArgumentException("outside round scope");
            this.session=session;this.grant=grant;this.turn=turn;this.role=role;this.digest=digest.clone();
        }
        boolean samePeer(Round other) {
            return other!=null&&session==other.session&&grant==other.grant&&turn==other.turn
                &&role!=other.role&&MessageDigest.isEqual(digest,other.digest);
        }
    }

    static final class Peer {
        final Round round;
        final boolean independentlyApproved;
        Peer(Round round,boolean independentlyApproved){this.round=round;this.independentlyApproved=independentlyApproved;}
    }

    private static final int OPEN=0, PARKED=1, PASSING_ONE=2, AFTER_PASS=3, RETIRED=4;
    private static final int MAX_POLLS=4;
    private volatile int state=OPEN;
    private final Thread owner=Thread.currentThread();
    private Round waiting;
    private long lastAt,expiresAt;
    private boolean accepted;

    private void onOwner(){if(Thread.currentThread()!=owner)throw new IllegalStateException("core owner only");}
    boolean controlsLocked(){return state!=OPEN;}
    boolean retired(){return state==RETIRED;}

    void park(Round r,boolean approvedByOwner,long now,long duration) {
        onOwner();
        if(r==null||!approvedByOwner||duration<=0||duration>10000||now<0||now>Long.MAX_VALUE-duration
                ||state!=OPEN)throw new IllegalStateException("unavailable pre-frame boundary");
        waiting=r;lastAt=now;expiresAt=now+duration;accepted=false;state=PARKED;
    }

    /** May park the ordinary game while pumping a bounded typed transport, not guest CPU/journal. */
    boolean blockFrame(long now,Pump pump,GuestReadback own) {
        onOwner();
        if(state==OPEN)return false;
        if(state!=PARKED)return true;
        if(now<lastAt||now>=expiresAt||!pump.live()){retire();return true;}
        lastAt=now;
        boolean drained=false;
        for(int i=0;i<MAX_POLLS;i++) {
            Peer p=pump.poll();
            if(p==null){drained=true;break;}
            if(!p.independentlyApproved||!waiting.samePeer(p.round)){
                retire();return true;
            }
            accepted=true;
        }
        if(!pump.live()){retire();return true;}
        if(!accepted||!drained)return true;
        if(!own.exact(waiting)||state!=PARKED||!pump.live()){retire();return true;}
        // A single local frame permission, not a socket-thread action or general resume.
        state=PASSING_ONE;return false;
    }

    void afterFrame(){
        onOwner();
        if(state==PASSING_ONE)state=AFTER_PASS;
    }

    void retire(){
        onOwner();state=RETIRED;waiting=null;accepted=false;
        // Do not clear lock here: normal Link has retired; this scope remains fenced.
    }
}
