package com.gba2apk.game;

import java.nio.file.Paths;

public final class BiosLowPowerProbe {
    private static final int IO=0x04000000,BASE=0x08000220;
    private static void need(boolean v,String what){
        if(!v)throw new AssertionError(what);
    }
    static Game stopped(boolean thumb,boolean keypadEnabled,boolean allKeys){
        Game g=new Game(new byte[0]);
        g.wh(IO+0x4,8);
        g.wh(IO+0x100,0xfffe);g.wh(IO+0x102,0xc1);
        g.wh(IO+0x132,allKeys?0xc003:0x4003);
        g.wh(IO+0x200,keypadEnabled?0x1001:1);
        g.wh(IO+0x208,0);
        // A previous VBlank pending in IF is not a Stop wake source.
        g.io[0x202]=1;
        g.psr(0x9f|(thumb?32:0));
        g.R[15]=BASE;
        g.stepLogicFrame(700000);
        need(g.frames()==0&&g.blocks()==1&&g.R[4]==0,"Stop dispatch must not execute continuation");
        return g;
    }
    static void frozen(Game g){
        int cycle=g.cycle,timer=g.timers[0];
        for(int i=0;i<8;i++)g.stepLogicFrame(700000);
        need(g.cycle==cycle&&g.timers[0]==timer&&g.frames()==0&&g.blocks()==1,
            "repeated host ticks must not advance CPU, LCD or timer");
        need((g.ldrh(IO+0x202)&0x1000)==0,"keypad IF must not be set in Stop");
    }
    static void bias(boolean thumb){
        Game g=new Game(new byte[0]);
        need(g.ldrh(IO+0x88)==0x200,"initial midpoint bias");
        int pc=0x08000260,count=0;
        for(int mode=0;mode<4;mode++)for(int initial=0;initial<1024;initial++)
            for(int enabled:new int[]{0,1,-1}){
                int top=mode<<14;
                g.wh(IO+0x88,top|0x3c00|initial);
                need(g.ldrh(IO+0x88)==(top|(initial&~1)),"preserve PWM and force reserved bias bit zero");
                g.psr(0x1f|(thumb?32:0));
                g.R[0]=enabled;g.R[15]=pc;
                need(Program.run(g,pc|(thumb?1:0))>0,"SoundBias executes");
                need(g.ldrh(IO+0x88)==(top|(enabled==0?0:0x200)),"SoundBias endpoint and preserved PWM bits");
                count++;
            }
        System.out.println("PASS "+count+" SoundBias endpoints, PWM bits and reserved bits");
    }
    public static void main(String[] args)throws Exception{
        boolean thumb=args[0].equals("thumb");
        bias(thumb);
        Game g=stopped(thumb,true,true);
        g.keys(1);frozen(g); // AND condition requires both selected inputs
        Headless.checkpoint(g,Paths.get(args[1]),true);
        Game loaded=new Game(new byte[0]);Headless.checkpoint(loaded,Paths.get(args[1]),false);
        loaded.keys(4);frozen(loaded);
        loaded.keys(3);
        need((loaded.ldrh(IO+0x202)&0x1000)==0,"asynchronous wake must not set keypad IF");
        loaded.stepLogicFrame(700000);
        need(loaded.reg(4)==0x39&&loaded.frames()==1,"restored Stop resumes after selected keypad event with IME off");
        Game disabled=stopped(thumb,false,false);
        disabled.keys(1);frozen(disabled);
        Game any=stopped(thumb,true,false);
        any.keys(1);any.stepLogicFrame(700000);
        need(any.reg(4)==0x39&&any.frames()==1,"OR condition accepts any selected key");
        System.out.println("PASS detached "+args[0]+" Stop freezes clocks, ignores masked input and survives a checkpoint");
    }
}
