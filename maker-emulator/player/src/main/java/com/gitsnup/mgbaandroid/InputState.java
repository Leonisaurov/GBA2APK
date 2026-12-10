package com.gitsnup.mgbaandroid;
import java.util.HashMap;
import java.util.Map;

/** Merges independent sources; native consumes GBA active-high key mask once per frame. */
public final class InputState {
    public static final int A=1,B=2,SELECT=4,START=8,RIGHT=16,LEFT=32,UP=64,DOWN=128,R=256,L=512,ALL=1023;
    private static final int H=RIGHT|LEFT,V=UP|DOWN;
    private final Map<Integer,Integer> touch=new HashMap<>();
    private final Map<Long,Integer> key=new HashMap<>();
    private final Map<Integer,Integer> axis=new HashMap<>(),hat=new HashMap<>();
    private int held,pending;
    private static int normalize(int k){
        if((k&H)==H) k&=~H;
        if((k&V)==V) k&=~V;
        return k&ALL;
    }
    private void changed(){
        int next=0;
        for(int k:touch.values())next|=k;
        for(int k:key.values())next|=k;
        for(int k:axis.values())next|=k;
        for(int k:hat.values())next|=k;
        if((next&H)==H)pending&=~H;
        if((next&V)==V)pending&=~V;
        next=normalize(next);
        pending|=next&~held;
        held=next;
    }
    private static <K> void set(Map<K,Integer> m,K id,int k){
        k&=ALL;
        if(k==0)m.remove(id);else m.put(id,k);
    }
    public synchronized void touch(int id,int k){set(touch,id,k);changed();}
    /** Replace all touch positions atomically (Android batches pointer changes). */
    public synchronized void touches(Map<Integer,Integer> points) {
        touch.clear();
        for(Map.Entry<Integer,Integer> entry:points.entrySet())set(touch,entry.getKey(),entry.getValue());
        changed();
    }
    public synchronized void key(int device,int code,int k) {
        long identity=((long)device<<32)|(code&0xffffffffL);
        set(key,identity,k);changed();
    }
    private static int direction(float v,int prev,int neg,int pos){
        if(!Float.isFinite(v))return 0;
        if(v>=((prev&pos)!=0?.35f:.55f))return pos;
        if(v<=-((prev&neg)!=0?.35f:.55f))return neg;
        return 0;
    }
    private static void axes(Map<Integer,Integer> map,int device,float x,float y){
        int old=map.getOrDefault(device,0);
        set(map,device,direction(x,old,LEFT,RIGHT)|direction(y,old,UP,DOWN));
    }
    public synchronized void motion(int device,float ax,float ay,float hx,float hy){
        axes(axis,device,ax,ay);
        axes(hat,device,hx,hy);
        changed();
    }
    public synchronized void disconnect(int device) {
        key.entrySet().removeIf(e->(int)(e.getKey()>>32)==device);
        axis.remove(device);hat.remove(device);changed();
        // Never replay taps belonging only to a removed input device.
        pending&=held;
    }
    public synchronized void cancelTouch(){
        touch.clear(); changed(); pending&=held;
    }
    public synchronized void clear() {touch.clear();key.clear();axis.clear();hat.clear();held=pending=0;}
    public synchronized int frame(){
        // Presses shorter than a render clock tick still affect one guest frame.
        int k=normalize(held | pending);pending=0;return k;
    }
    public synchronized int held(){return held;}
}
