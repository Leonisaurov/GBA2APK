package com.gba2apk.game;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.Arrays;

final class Probe {
    static final int IO=0x04000000, CNT=IO+0xb8, SRC=0x03000220, DST=0x03000320;
    static Method advance;
    static Field timed;
    static void need(boolean ok,String why){if(!ok)throw new AssertionError(why);}
    static TimedDma dma(Game g)throws Exception{return (TimedDma)timed.get(g);}
    static void step(Game g,int ticks)throws Exception{advance.invoke(g,ticks);}
    static Game arm(boolean guard)throws Exception{
        Game g=new Game(new byte[0]);g.enableExperimentalTimedRamDma();
        g.testGroupedDmaPreflight=guard;
        for(int i=0;i<4;i++)g.wh(SRC+2*i,0x100+i);
        g.ww(IO+0xb0,SRC);g.ww(IO+0xb4,DST);g.ww(CNT,0xe0000004);
        return g;
    }
    static void denied(Game g,int address,int value){
        try{g.ww(address,value);}
        catch(IllegalStateException e){
            need(e.getMessage().startsWith("edición DMA durante transferencia temporizada experimental"),"unexpected rejection");
            return;
        }
        throw new AssertionError("forbidden grouped edit accepted");
    }
    static void untouched(Game g,int a,int value)throws Exception{
        byte[] before=g.io.clone();int[] src=g.dmaSrc.clone(),dst=g.dmaDst.clone();
        int[] seen={0};g.wordObserver=(r,p,v)->seen[0]++;
        TimedDma d=dma(g);boolean busy=d.busBusy();
        long time=d.now(),deadline=d.nextDeadline();
        denied(g,a,value);
        need(Arrays.equals(before,g.io)&&Arrays.equals(src,g.dmaSrc)&&Arrays.equals(dst,g.dmaDst),"halfword or pointer mutated");
        need(d.now()==time&&d.nextDeadline()==deadline&&d.queued(0)&&d.busBusy()==busy&&seen[0]==0,
                "DMA clock/queue or observer changed");
        g.wordObserver=null;
    }
    public static void main(String[] args)throws Exception{
        need(Program.NO_CARTRIDGE,"detached only");
        advance=Game.class.getDeclaredMethod("advance",int.class);advance.setAccessible(true);
        timed=Game.class.getDeclaredField("timedRamDma");timed.setAccessible(true);
        Game legacy=arm(false);step(legacy,1008);denied(legacy,CNT,0x00000009);
        need(legacy.rh(CNT)==9,"legacy failure did not expose partial CNT_L write");
        Game active=arm(true), control=arm(true);
        step(active,1008);step(control,1008);
        need(dma(active).busBusy(),"not active");
        untouched(active,CNT,0x00000009);
        untouched(active,0x140000bb,0xa040000a); // normalize exactly as existing ww/wh.
        step(active,30);step(control,30);
        need(Arrays.equals(active.io,control.io)&&active.rw(DST)==control.rw(DST),"control mismatch");
        for(int i=0;i<4;i++)need(active.rh(DST+2*i)==0x100+i,"transfer damaged");
        need(active.rh(DST+8)==0&&active.dmaSrc[0]==SRC+8&&(active.rh(IO+0x202)&0x100)!=0,"count or completion damaged");
        Game pending=arm(true);step(pending,1006);
        need(dma(pending).queued(0)&&!dma(pending).busBusy(),"not pending");
        untouched(pending,CNT,0xa040000b);
        pending.ww(CNT,0x0000000c);
        need(pending.rh(CNT)==12&&!dma(pending).queued(0),"pending disable must still cancel");
        Game idle=arm(true);idle.ww(CNT,0x00000005);
        need(idle.rh(CNT)==5&&!dma(idle).queued(0),"inactive grouped write");
        Game same=arm(true);step(same,1008);same.ww(CNT,0xe0000006);
        need(same.rh(CNT)==6&&dma(same).busBusy(),"unchanged CNT_H accepted");
        step(same,30);
        need(same.rh(DST+8)==0&&same.dmaSrc[0]==SRC+8,"same-high control did not relatch count");
        System.out.println("PASS atomic refusal, active high alias and valid inactive/pending/same-high controls");
    }
}
