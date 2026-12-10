package com.gba2apk.game;

import java.lang.reflect.Method;

/** Synthetic ordering witness; the opt-in CPU timing is not a hardware model. */
final class CheckpointDmaVisibilityProbe {
    private static final int ARM=0x080000c0,THUMB=0x08000101,IO=0x04000000,
        CELL=0x03001000,SRC=0x03000200,CPU=0x5a5a7777;
    private static final int[] CYCLES=new int[2];
    private static void eq(int expected,int got,String label){
        if(expected!=got)throw new AssertionError(label+": expected "+expected+", got "+got);
    }

    private static void run(Method advance,boolean checkpoint,int count,int start)throws Exception{
        Game g=new Game(new byte[0]);
        g.enableExperimentalTimedRamDma();
        g.R[15]=ARM;g.R[0]=CPU;g.R[1]=CELL;g.R[2]=THUMB;
        if(checkpoint)g.enableExperimentalCpuCheckpoints(Program::runCheckpoint);
        g.wh(IO+4,0x10);
        for(int i=0;i<4;i++)g.wh(SRC+2*i,(i+1)*0x1111);
        g.ww(IO+0xb0,SRC);g.ww(IO+0xb4,CELL);
        if(start<1006&&count!=0)g.ww(IO+0xb8,0xe0400000|count);
        advance.invoke(g,start);
        if(start>1006&&count!=0)g.ww(IO+0xb8,0xe0400000|count);
        int[] seen={0};
        g.blockObserver=key->{
            if(key!=THUMB||seen[0]++!=0)return;
            int expected=checkpoint||count==0||start>1006?CPU:((CPU&0xffff0000)|count*0x1111);
            eq(expected,g.rw(CELL),"observed order at first Thumb dispatch");
            eq(count==0||start>1006?0:0x100,g.rh(IO+0x202)&0x100,"completion IF");
            eq(2,g.rh(IO+0x202)&2,"shared HBlank IF");
            if(start==1004&&count==4)CYCLES[checkpoint?1:0]=g.cycle;
        };
        g.stepLogicFrame(300000);
        if(seen[0]<1)throw new AssertionError("missing first Thumb observer");
    }
    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected detached guest");
        Method advance=Game.class.getDeclaredMethod("advance",int.class);
        advance.setAccessible(true);
        for(int count:new int[]{0,1,4})for(boolean checkpoint:new boolean[]{false,true})
            run(advance,checkpoint,count,1004);
        // At 1018, arm after the trigger so both paths have no in-line DMA;
        // DMA is pending for the next HBlank, beyond the first dispatch.
        for(boolean checkpoint:new boolean[]{false,true})run(advance,checkpoint,4,1018);
        System.out.println("PASS: default block leaves DMA final; checkpoints let later guest store win; first Thumb cycles "+
            CYCLES[0]+"/"+CYCLES[1]+" are model observations, not hardware.");
    }
}
