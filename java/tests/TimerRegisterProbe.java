package com.gba2apk.game;

import java.lang.reflect.Method;
import java.util.Random;

public final class TimerRegisterProbe {
    private static final int BASE=0x04000100,IF=0x04000202;
    private static final int[] DIV={1,64,256,1024};
    private static Method advance;

    private static void eq(int want,int got,String context) {
        if(got!=want)throw new AssertionError(context+": "+Integer.toHexString(got)+" != "+Integer.toHexString(want));
    }
    private static int address(int channel){return BASE+4*channel;}
    private static void tick(Game g,int cycles)throws Exception{advance.invoke(g,cycles);}

    private static void transitions()throws Exception {
        for(int t=0;t<4;t++){
            Game g=new Game(new byte[0]);
            int a=address(t);
            g.ww(a,0x0000fffa);
            eq(0,g.ldrh(a),"write while disabled changes only reload "+t);
            g.wh(a+2,0xfff8);
            eq(0xc0,g.ldrh(a+2),"unused control bits "+t);
            eq(0xfffa,g.ldrh(a),"initial enable loads current reload "+t);
            tick(g,3);
            eq(0xfffd,g.ldrh(a),"three ticks "+t);
            g.wh(a,0x1245);
            eq(0xfffd,g.ldrh(a),"changing reload leaves running counter "+t);
            tick(g,3);
            eq(0x1245,g.ldrh(a),"reload after overflow "+t);
            eq(8<<t,g.ldrh(IF),"overflow IRQ "+t);
            g.wh(IF,8<<t);g.wh(a+2,0);
            g.wb(a,0x13);g.wb(a+1,0x6b);
            tick(g,1025);
            eq(0x1245,g.ldrh(a),"stop freezes old counter, not write latch "+t);
            eq(0x45,g.rb(a),"counter low byte "+t);
            eq(0x12,g.rb(a+1),"counter high byte "+t);
            eq(0,g.ldrh(IF),"no new IRQ while disabled "+t);
            g.wb(a+2,0x84);
            eq(0x84,g.ldrh(a+2),"control retains programmed cascade bit "+t);
            eq(0x6b13,g.ldrh(a),"enable edge copies newest latch "+t);
            // Timer0 retains the bit for readback but continues on its
            // own clock; Timer1–3 wait while the predecessor is stopped.
            tick(g,2);
            int active=t==0?0x6b15:0x6b13;
            eq(active,g.ldrh(a),"count-up behavior follows channel "+t);
            g.wh(a,0x0001);g.wh(a+2,0x80);
            eq(active,g.ldrh(a),"writing enable when already set must not reload "+t);
        }
    }
    private static void compare(Game g,int[] period,int[] ctl,int cycles) {
        int carry=0,irq=0;
        for(int t=0;t<4;t++){
            int events=0,counter=0;
            if((ctl[t]&128)!=0){
                int pulses=t>0&&(ctl[t]&4)!=0?carry:cycles/DIV[ctl[t]&3];
                events=pulses/period[t];
                counter=65536-period[t]+pulses%period[t];
            }
            if(events>0&&(ctl[t]&64)!=0)irq|=8<<t;
            eq(counter,g.ldrh(address(t)),"counter "+t+" @ "+cycles);
            carry=events;
        }
        eq(irq,g.ldrh(IF),"IRQ mask @ "+cycles);
    }
    private static void steadyState()throws Exception {
        Random random=new Random(0x716a29L);
        for(int i=0;i<96;i++){
            int[] periods=new int[4],controls=new int[4];
            Game g=new Game(new byte[0]);
            for(int t=0;t<4;t++){
                periods[t]=i==0?2:1+random.nextInt(19);
                int ctl=i==0?(t==0?0xc0:0xc4):(random.nextInt(4)|random.nextInt(2)*4|random.nextInt(2)*64|
                    (random.nextInt(5)==0?0:128));
                controls[t]=ctl;
                g.ww(address(t),(65536-periods[t])|(ctl<<16));
            }
            int elapsed=0;
            for(int sample=0;sample<8;sample++){
                int n=i==0?2:1+random.nextInt(4097);
                tick(g,n);elapsed+=n;
                compare(g,periods,controls,elapsed);
            }
            if(i==0)eq(0x78,g.ldrh(IF),"four-stage chain reaches final IRQ");
        }
    }
    public static void main(String[] args)throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached generated runtime required");
        advance=Game.class.getDeclaredMethod("advance",int.class);
        advance.setAccessible(true);
        transitions();steadyState();
        System.out.println("PASS all four timer register banks, start/stop/reload, four dividers, cascade and IRQ against 768 samples");
    }
}
