package com.gba2apk.game;

import java.lang.reflect.Method;

class RouteProbe {
    static int sample(int fifo,int route,boolean full) throws Exception {
        Game g=new Game(new byte[0]);
        g.wh(0x04000084,(short)0x80);
        g.wh(0x04000082,(short)((route<<(8+4*fifo))|(full?4<<fifo:0)));
        g.ww(0x040000a0+4*fifo,0x20202020);
        Method overflow=Game.class.getDeclaredMethod("overflow",int.class);
        overflow.setAccessible(true);
        overflow.invoke(g,0);
        short[] out=new short[2];
        if(g.drainAudio(out)!=1)throw new AssertionError("Expected one sample");
        return out[0];
    }
    public static void main(String[] args)throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("Expected detached classes");
        for(int fifo=0;fifo<2;fifo++)for(int route=1;route<=3;route++) {
            int full=sample(fifo,route,true),half=sample(fifo,route,false);
            if(full!=4096||half!=2048)throw new AssertionError(full+"/"+half);
            System.out.printf("JVM mono fifo=%d route=%d half/full=%d/%d%n",fifo,route,half,full);
        }
    }
}
