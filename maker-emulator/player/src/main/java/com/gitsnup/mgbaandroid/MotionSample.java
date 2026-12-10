package com.gitsnup.mgbaandroid;

/** Converts display-relative SI sensor data to bounded mGBA cartridge samples. */
final class MotionSample {
    static final int LIMIT=384;
    static final long FRESH_NS=500_000_000;
    static final float GRAVITY=9.80665f;
    static final float GYRO_FULL_SCALE=(float)(2*Math.PI); // radians/second
    static final int TILT=1, GYRO=2;
    private MotionSample(){}
    static float screenX(float x,float y,int rotation){
        switch(rotation){case 1:return y;case 2:return -x;case 3:return -y;default:return x;}
    }
    static float screenY(float x,float y,int rotation){
        switch(rotation){case 1:return -x;case 2:return -y;case 3:return x;default:return y;}
    }
    static int scale(float value,float zero,float full){
        float delta=value-zero;
        return Float.isFinite(delta)?Math.round(Math.max(-1f,Math.min(1f,delta/full))*LIMIT):0;
    }
    static boolean fresh(long now,long timestamp){
        return timestamp>0 && now>=timestamp && now-timestamp<=FRESH_NS;
    }
}
