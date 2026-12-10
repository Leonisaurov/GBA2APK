package com.gitsnup.mgbaandroid;
public final class MotionSampleTest {
    private static void eq(long expected,long found){if(expected!=found)throw new AssertionError(expected+" != "+found);}
    public static void main(String[] args) {
        float[][] xy={{2,3},{3,-2},{-2,-3},{-3,2}};
        for(int rotation=0;rotation<4;rotation++){
            eq((long)xy[rotation][0],(long)MotionSample.screenX(2,3,rotation));
            eq((long)xy[rotation][1],(long)MotionSample.screenY(2,3,rotation));
        }
        for(float scale:new float[]{MotionSample.GRAVITY,MotionSample.GYRO_FULL_SCALE}){
            eq(0,MotionSample.scale(0,0,scale));
            eq(0,MotionSample.scale(11,11,scale));
            eq(192,MotionSample.scale(3+scale/2,3,scale));
            eq(-192,MotionSample.scale(3-scale/2,3,scale));
            eq(384,MotionSample.scale(90,0,scale));
            eq(-384,MotionSample.scale(-90,0,scale));
            eq(0,MotionSample.scale(Float.NaN,0,scale));
            eq(0,MotionSample.scale(0,Float.POSITIVE_INFINITY,scale));
        }
        long now=1_000_000_000L;
        if(!MotionSample.fresh(now,now) || !MotionSample.fresh(now,now-500_000_000L) ||
            MotionSample.fresh(now,now-500_000_001L) || MotionSample.fresh(now,0) ||
            MotionSample.fresh(now,now+1))throw new AssertionError("fresh");
        System.out.println("PASS rotation, calibrated scaling, clamps, malformed numbers and freshness boundary");
    }
}
