package com.gba2apk.game;

import java.lang.reflect.Method;

public final class GuardWitness {
    private static final int SRC=0x02000600,DST=SRC+4;
    public static void main(String[] args)throws Exception {
        Method method=Game.class.getDeclaredMethod("tryExperimentalFastCopyBurst",int.class);
        method.setAccessible(true);
        for(int[] rejected:new int[][]{
            {SRC,DST,0,0}, {SRC,DST,0x01000001,8}, {SRC+1,DST+1,1,8},
            {SRC,0x06000000,1,8}, {SRC,0x02040604,1,8}, {SRC,SRC+32,9,16},
            {DST,SRC,1,8}, {0x0203ffdc,0x0203ffe4,1,8}
        }){
            Game g=new Game(new byte[0]);
            g.R[0]=rejected[0];g.R[1]=rejected[1];g.R[2]=rejected[2];
            g.wordObserver=(write,address,value)->{throw new AssertionError("rejected guard touched the bus");};
            if((Boolean)method.invoke(g,rejected[3]))throw new AssertionError("guard admitted unsupported inputs");
        }
        // Last aligned 32-byte destination span is inside EWRAM, not clipped.
        Game edge=new Game(new byte[0]);edge.R[0]=0x0203ffdc;edge.R[1]=0x0203ffe0;edge.R[2]=1;
        for(int i=0;i<8;i++)edge.ww(edge.R[0]+4*i,0x10203040+i);
        if(!(Boolean)method.invoke(edge,8)||edge.rw(0x0203fffc)!=0x10203047)
            throw new AssertionError("exact upper bound should work");
        Game irq=new Game(new byte[0]);irq.R[0]=SRC;irq.R[1]=DST;irq.R[2]=1;
        irq.wh(0x04000208,1);
        irq.wordObserver=(write,address,value)->{throw new AssertionError("IRQ-enabled guard touched the bus");};
        if((Boolean)method.invoke(irq,8))throw new AssertionError("IRQ-enabled guard was admitted");
        System.out.println("PASS narrow guard: no bus effects if rejected; exact final EWRAM word admitted");
    }
}
