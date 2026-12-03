package com.gba2apk.game;

final class Shape {
    static boolean affine(int ch,int when,int ctl,int source,int dest,int count,int armedMask,
                          boolean inVisibleBlank,boolean materialized,boolean anotherQueued) {
        if(ch<0||ch>=4||when!=2||!inVisibleBlank||armedMask!=(1<<ch)||anotherQueued||!materialized)
            return false;
        if((ctl&0x8000)==0||((ctl>>>12)&3)!=2||
           ((ctl>>>5)&3)!=2||((ctl>>>7)&3)!=0||
           (ctl&(0x0400|0x0200|0x0800))!=0)
            return false;
        // Keep the candidate within one line's timing budget, independent
        // of a particular long-transfer screenshot or count.
        if(count<1||count>256||(source&1)!=0||source<0x03000000||
           (long)source+2L*count>0x03008000)return false;
        return dest==0x04000028||dest==0x04000038;
    }
}
