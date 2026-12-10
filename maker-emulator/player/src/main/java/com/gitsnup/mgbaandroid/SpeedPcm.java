package com.gitsnup.mgbaandroid;

/** Fixed-rate stereo PCM for an emulator paced faster or slower than real time. */
final class SpeedPcm {
    private int halfUnits=FramePacer.NORMAL;
    private int partial, sumLeft, sumRight;

    void reset(int speed){
        if(!FramePacer.valid(speed))throw new IllegalArgumentException("audio speed");
        halfUnits=speed;
        partial=sumLeft=sumRight=0;
    }

    /** 1× copies identically. Fast rates average each group to reduce aliasing. */
    int convert(short[] src,int frames,short[] dest){
        int out=0;
        if(halfUnits==1){
            for(int i=0;i<frames*2;i+=2){
                dest[out++]=src[i];dest[out++]=src[i+1];
                dest[out++]=src[i];dest[out++]=src[i+1];
            }
            return out/2;
        }
        if(halfUnits==FramePacer.NORMAL){
            System.arraycopy(src,0,dest,0,frames*2);
            return frames;
        }
        int group=halfUnits/2;
        for(int i=0;i<frames*2;i+=2){
            sumLeft+=src[i];sumRight+=src[i+1];
            if(++partial==group){
                dest[out++]=(short)(sumLeft/group);
                dest[out++]=(short)(sumRight/group);
                partial=sumLeft=sumRight=0;
            }
        }
        return out/2;
    }
}
