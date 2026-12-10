package com.gitsnup.mgbaandroid;

/** Converts exact GBA hardware cycles to uptimeMillis deadlines without cumulative drift. */
final class FramePacer {
    static final int NORMAL=2;
    private static final long TWO_FRAME_MILLIS_CYCLES=2L*280896000L;
    private static final long GBA_HZ=16777216L;
    private long deadline, remainder;
    private int halfUnits=NORMAL;
    static boolean valid(int value){return value==1||value==2||value==4||value==6||value==8||value==10;}
    void reset(long now,int nextRate){
        if(!valid(nextRate))throw new IllegalArgumentException("rate");
        deadline=now;remainder=0;halfUnits=nextRate;
    }
    long advance(long now){
        // After a pause or extended stall do not issue an unbounded burst to catch up.
        if(now-deadline>50)reset(now,halfUnits);
        long denominator=GBA_HZ*halfUnits;
        remainder+=TWO_FRAME_MILLIS_CYCLES;
        deadline+=remainder/denominator;
        remainder%=denominator;
        return deadline;
    }
}
