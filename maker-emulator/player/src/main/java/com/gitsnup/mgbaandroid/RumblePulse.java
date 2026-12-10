package com.gitsnup.mgbaandroid;

/** Bounds vibration independently from emulation or fast-forward speed. */
final class RumblePulse {
    static final int IGNORE=-1, STOP=0, DURATION_MS=48, REFRESH_MS=32;
    private long last;
    private boolean playing;

    int onFrame(int strength,long now){
        int bounded=Math.max(0,Math.min(255,strength));
        if(bounded==0){
            return stop()?STOP:IGNORE;
        }
        if(playing && now>=last && now-last<REFRESH_MS)return IGNORE;
        last=now;
        playing=true;
        return bounded;
    }

    boolean stop(){
        boolean had=playing;
        playing=false;
        return had;
    }
}
