package com.gba2apk.game;

import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.Arrays;

final class Probe {
    static final int JOURNAL=0x02002000, IME=0x04000208, IF=0x04000202;
    static void require(boolean ok,String what){if(!ok)throw new AssertionError(what);}
    static Game cold(){return new Game(new byte[0]);}
    static void step(Game g){g.stepLogicFrame(500000);}
    static void equal(Game a,Game b,String what){
        require(a.frames()==b.frames()&&a.cycle==b.cycle&&a.CPSR==b.CPSR,what+" frame/cycle/PSR");
        require(Arrays.equals(a.R,b.R)&&Arrays.equals(a.timers,b.timers)&&Arrays.equals(a.timerTicks,b.timerTicks),
                what+" CPU/timer prescale");
        require(a.rh(IF)==b.rh(IF)&&a.rh(IME)==b.rh(IME)&&a.rh(0x04000200)==b.rh(0x04000200),
                what+" IRQ flags/enable");
        for(int i=0;i<84;i+=4)require(a.rw(JOURNAL+i)==b.rw(JOURNAL+i),what+" journal at "+i);
    }
    static void dropOne(Game g){
        int n=g.rw(JOURNAL);
        g.wh(IME,0);
        step(g);
        require((g.rh(IF)&1)==1&&g.rw(JOURNAL)==n,"IRQ request latched, handler not run");
        g.wh(IF,1); // explicitly discard, not defer, only this VBlank IRQ
        g.wh(IME,1);
    }
    public static void main(String[] arg)throws Exception{
        require(Program.NO_CARTRIDGE,"runtime cartridge");
        Path with=Paths.get(arg[0],"with"), without=Paths.get(arg[0],"without");
        Game clean=cold(), watched=cold(), resumed=cold(), coldSkip=cold(), restoreSkip=cold(), own=cold();
        int[] watchCount={0}, ownCount={0};
        watched.blockObserver=k->watchCount[0]++;
        own.blockObserver=k->ownCount[0]++;
        for(int frame=1;frame<=4;frame++){
            step(clean);step(watched);step(coldSkip);equal(clean,watched,"watched");
        }
        require(clean.rw(JOURNAL)==4&&watchCount[0]>0,"4 real IRQs");
        Headless.checkpointOutsideRaster(watched,with,true);
        Headless.checkpointOutsideRaster(clean,without,true);
        require(Arrays.equals(java.nio.file.Files.readAllBytes(with),java.nio.file.Files.readAllBytes(without)),
                "observer changed checkpoint bytes");
        Headless.checkpointOutsideRaster(resumed,with,false);
        Headless.checkpointOutsideRaster(restoreSkip,with,false);
        Headless.checkpointOutsideRaster(own,with,false);
        require(resumed.blockObserver==null&&restoreSkip.blockObserver==null&&own.blockObserver!=null&&ownCount[0]==0,
                "observer leaked or replaced");
        int visits=watchCount[0];
        equal(clean,resumed,"resume at F4");
        for(int frame=5;frame<=8;frame++){
            step(clean);step(resumed);step(own);
            if(frame==5){dropOne(coldSkip);dropOne(restoreSkip);}else{step(coldSkip);step(restoreSkip);}
            equal(clean,resumed,"cold vs restored after F"+frame);
            equal(clean,own,"restore with recipient observer");
            equal(coldSkip,restoreSkip,"skipped IRQ cold vs restored");
        }
        require(watchCount[0]==visits&&ownCount[0]>0,"observer belongs to original instance");
        require(clean.rw(JOURNAL)==8&&resumed.rw(JOURNAL)==8&&restoreSkip.rw(JOURNAL)==7,"IRQ totals");
        int f4=clean.rh(JOURNAL+4*4), f5=clean.rh(JOURNAL+4*5), f6=clean.rh(JOURNAL+4*6);
        require(f5-f4==4389&&f6-f4==8778&&restoreSkip.rh(JOURNAL+4*5)==f6&&
            restoreSkip.rh(JOURNAL+4*5+2)==160,"skip preserved clock/phase");
        System.out.println("PASS F4 checkpoint: observer excluded, F5-F8 exact, skipped IRQ yields exactly one 8778-tick gap");
    }
}
