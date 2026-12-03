package com.gba2apk.game;

import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.Arrays;

/** Fixed-rate PCM via the existing PSG-enabled path: JVM only. */
public final class FixedPcmClockProbe {
    static final int IO=0x04000000;
    static void eq(int expected,int value){
        if(expected!=value)throw new AssertionError(expected+" != "+value);
    }
    static Method advance() throws Exception {
        Method step=Game.class.getDeclaredMethod("advance",int.class);
        step.setAccessible(true);return step;
    }
    static int counter(Game g,String name)throws Exception{
        Field f=Game.class.getDeclaredField(name);f.setAccessible(true);return f.getInt(g);
    }
    static Game create(boolean fixed,int period){
        Game g=new Game(new byte[0]);
        if(fixed)g.enableExperimentalFixedPcm();
        g.wh(IO+0x84,0x80);g.wh(IO+0x82,0x0304);
        g.wh(IO+0x100,65536-period);g.wh(IO+0x102,0x80);g.ww(IO+0xa0,0x100c0804);
        return g;
    }
    static void run(String kind,boolean fixed)throws Exception{
        Method step=advance();int p=kind.equals("divider")?512:1024;
        Game g=create(fixed,p);
        if(kind.equals("route")){g.wh(IO+0x104,65536-512);g.wh(IO+0x106,0x80);}
        step.invoke(g,p);eq(fixed?32768:16777216/p,g.audioRate());
        try{g.enableExperimentalFixedPcm();throw new AssertionError("late mode admitted");}
        catch(IllegalStateException expected){}
        int due;int[] expected;
        if(kind.equals("route")){
            g.wh(IO+0x82,0x0704);due=512;
            expected=fixed?new int[]{0,512,1024}:new int[]{512,1024};
        }else if(kind.equals("reload")){
            g.wh(IO+0x100,65536-512);due=1536;
            expected=fixed?new int[]{0,512,512,1024,1536}:new int[]{512,1024,1536};
        }else{
            g.wh(IO+0x102,0x81);due=32768;
            expected=new int[fixed?65:2];Arrays.fill(expected,512);expected[expected.length-1]=1024;
        }
        eq(fixed||!kind.equals("divider")?32768:512,g.audioRate());
        step.invoke(g,due-1);step.invoke(g,1);
        short[] out=new short[128];eq(expected.length,g.drainAudio(out));
        for(int i=0;i<expected.length;i++)eq(expected[i],out[i]);
    }
    static void pressure()throws Exception{
        Game g=create(true,512);Method step=advance();
        step.invoke(g,512);
        g.wh(IO+0x82,0);
        step.invoke(g,8191*512);eq(8192,counter(g,"pcmHead"));eq(0,counter(g,"pcmTail"));
        g.wh(IO+0x82,0x0304);
        step.invoke(g,512);
        eq(8192,counter(g,"pcmHead"));eq(0,counter(g,"pcmTail"));
        short[] out=new short[8192];eq(8192,g.drainAudio(out));eq(512,out[0]);
        for(int i=1;i<out.length;i++)eq(0,out[i]);
        step.invoke(g,512);
        eq(8193,counter(g,"pcmHead"));eq(8192,counter(g,"pcmTail"));
        eq(1,g.drainAudio(out));eq(1536,out[0]);
    }
    public static void main(String[] args)throws Exception{
        for(String k:new String[]{"route","reload","divider"}){run(k,false);run(k,true);}
        pressure();
        System.out.println("PASS six fixed PCM clock traces and full-ring newest-drop control");
    }
}
