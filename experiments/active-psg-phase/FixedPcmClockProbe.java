package com.gba2apk.game;

import java.lang.reflect.Method;
import java.util.Arrays;

public final class FixedPcmClockProbe {
    static final int IO=0x04000000;
    static short[] trace(boolean direct,boolean tone,boolean protectedMix,int route,int bias,int voiceAt)throws Exception{
        Game g=new Game(new byte[0]);g.enableExperimentalFixedPcm(protectedMix);
        g.wh(IO+0x84,0x80);g.wh(IO+0x88,bias);g.wh(IO+0x82,(direct?route:0)|0x400c);
        g.ww(IO+0xa0,0x04040404);g.ww(IO+0xa4,0xf8f8f8f8);
        g.wh(IO+0x100,65536-512);g.wh(IO+0x104,65536-1024);
        g.wh(IO+0x102,0x80);g.wh(IO+0x106,0x80);
        Method step=Game.class.getDeclaredMethod("advance",int.class);step.setAccessible(true);
        step.invoke(g,voiceAt);
        if(tone){g.wh(IO+0x80,0x1077);g.wh(IO+0x62,0xf080);g.wh(IO+0x64,0x8000|1750);}
        step.invoke(g,4096-voiceAt);
        short[] out=new short[12];return Arrays.copyOf(out,g.drainAudio(out));
    }
    static void eq(short[] a,short[] b,String why){
        if(!Arrays.equals(a,b))throw new AssertionError(why+": "+Arrays.toString(b));
    }
    static short[] sum(short[] a,short[] b){
        if(a.length!=8||b.length!=8)throw new AssertionError("unexpected host cadence");
        short[] c=new short[8];for(int i=0;i<8;i++)c[i]=(short)(a[i]+b[i]);return c;
    }
    static int firstDifference(short[] a,short[] b){
        for(int i=0;i<a.length;i++)if(a[i]!=b[i])return i;
        return -1;
    }
    public static void main(String[] args)throws Exception{
        for(int at:new int[]{0,511,512,513}){
            short[] direct=trace(true,false,false,0x1200,0x03f0,at);
            short[] tone=trace(false,true,false,0x1200,0x03f0,at);
            short[] raw=trace(true,true,false,0x1200,0x03f0,at);
            short[] protectedMix=trace(true,true,true,0x1200,0x03f0,at);
            eq(sum(direct,tone),raw,"legacy mix not additive");
            int first=firstDifference(raw,protectedMix);
            if(first!=(at<512?-1:0))throw new AssertionError("wrong gating phase");
            int start=0;while(start<tone.length&&tone[start]==0)start++;
            if(start!=(at<512?0:1))throw new AssertionError("wrong oscillator onset");
            System.out.printf("start_cycle=%d first_PSG_host_cycle=%d first_opt_in_difference=%d active_mix=%s%n",at,
                512*(start+1),first<0?-1:512*(first+1),Arrays.toString(protectedMix));
        }
        short[] unbiased=trace(true,true,true,0x1200,0x0200,0);
        short[] high=trace(true,true,true,0x1200,0x03f0,0);
        eq(unbiased,high,"active-mix bias unexpectedly applied");
        for(int mode=0;mode<4;mode++)eq(high,trace(true,true,true,0x1200,0x03f0|mode<<14,0),"active-mix PWM mode changed host data");
        eq(high,trace(true,true,true,0x3300,0x03f0,0),"mono route assignment unexpectedly changes legacy PCM");
        System.out.println("PASS active mixed route fades to legacy at the measured host tick; bias/PWM and physical side separation absent there");
    }
}
