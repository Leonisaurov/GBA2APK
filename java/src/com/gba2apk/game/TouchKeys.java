package com.gba2apk.game;

/** Áreas compartidas entre la vista Android y el arnés JVM. */
public final class TouchKeys {
    public static final int A=1,B=2,SELECT=4,START=8,RIGHT=16,LEFT=32,UP=64,DOWN=128,R=256,L=512;
    public static final String[] LABEL={"L","R","↑","←","↓","→","B","A","SELECT","START"};
    public static final int[] MASK={L,R,UP,LEFT,DOWN,RIGHT,B,A,SELECT,START};
    // x, y, radio en unidades de una vista 1000 × 500.
    public static final int[][] ZONES={
        {70,65,46},{930,65,46},{125,245,44},{75,296,44},{125,347,44},
        {175,296,44},{850,319,46},{935,262,46},{435,457,51},{565,457,51}
    };
    private final java.util.Map<Integer,Integer> held=new java.util.HashMap<>();
    public void touch(int id,float x,float y,int w,int h,boolean pressed){
        if(!pressed){held.remove(id);return;}
        if(w<=0||h<=0)return;
        float nx=x*1000/w,ny=y*500/h;int mask=0;
        for(int i=0;i<ZONES.length;i++){
            int[] q=ZONES[i];float dx=nx-q[0],dy=ny-q[1];
            if(dx*dx+dy*dy<q[2]*q[2]){mask=MASK[i];break;}
        }
        if(mask==0)held.remove(id);else held.put(id,mask);
    }
    public int mask(){int out=0;for(int n:held.values())out|=n;return out;}
    public void clear(){held.clear();}
}
