package com.gba2apk.game;
import java.lang.reflect.*;
class Probe {
    static final int CNT=0x04000082;
    static final Method TIMER, CLOCK;
    static final Field HELD,REM;
    static {
        try{
            TIMER=Game.class.getDeclaredMethod("overflow",int.class);TIMER.setAccessible(true);
            CLOCK=Game.class.getDeclaredMethod("advanceSquare",int.class);CLOCK.setAccessible(true);
            HELD=Game.class.getDeclaredField("heldPcm");HELD.setAccessible(true);
            REM=Game.class.getDeclaredField("fifoRemaining");REM.setAccessible(true);
        }catch(Exception e){throw new RuntimeException(e);}
    }
    static void want(String what,int got,int expected) {
        if(got!=expected)throw new AssertionError(what+" got "+got+" expected "+expected);
    }
    static void render(Game g,int expected)throws Exception{
        CLOCK.invoke(g,512);short[] sample=new short[2];
        want("sample count",g.drainAudio(sample),1);
        want("sample",sample[0],expected);
    }
    static void tick(Game g,int t,int expected)throws Exception{
        TIMER.invoke(g,t);
        render(g,expected);
    }
    static int held(Game g,int ch)throws Exception{return ((int[])HELD.get(g))[ch];}
    static int rem(Game g,int ch)throws Exception{return ((int[])REM.get(g))[ch];}
    static void set(Game g,int value){g.wh(CNT,(short)value);}
    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("Expected detached runtime");
        for(int ch=0;ch<2;ch++){
            Game g=new Game(new byte[0]);g.wh(0x04000084,(short)0x80);
            int enabled=0x300<<(4*ch),vol=4<<ch,other=(0x300<<(4*(1-ch)))|
                (1<<(10+4*(1-ch)))|(4<<(1-ch)), reset=0x800<<(4*ch);
            set(g,enabled|vol|other);
            g.ww(0x040000a0+4*ch,0x281e140a);
            g.ww(0x040000a0+4*(1-ch),0x04030201);
            tick(g,1,128);tick(g,0,1408);
            set(g,enabled|other);want("gain write retains signed held",held(g,ch),10);render(g,768);
            tick(g,0,1408);want("half scale of next 20",held(g,ch),20);
            set(g,other);tick(g,0,128);want("route mute retains latch",held(g,ch),20);
            want("route mute did not consume shifter",rem(g,ch),2);
            set(g,enabled|other);tick(g,0,2048);
            set(g,enabled|vol|other|reset);
            want("reset clears held before next overflow",held(g,ch),0);
            want("reset clears remainder",rem(g,ch),0);
            want("non-selected FIFO preserved",held(g,1-ch),1);render(g,128);
            tick(g,1,256);tick(g,0,256);
            g.ww(0x040000a0+4*ch,0xfefefefe);
            for(int i=0;i<4;i++)tick(g,0,0);
            want("last held when shifter empty but no next tick",held(g,ch),-2);
            tick(g,0,256);
            want("underrun at eligible overflow clears held",held(g,ch),0);
            System.out.println("PASS channel "+ch+" reset vs mute vs underrun; each other's timer isolated");
        }
    }
}
