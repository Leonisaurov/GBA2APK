package com.gba2apk.game;

import static com.gba2apk.game.CpuCheckpoint.Cursor;
import static com.gba2apk.game.CpuCheckpoint.Result;

public final class GeneratedCpuCheckpointProbe {
    private static final int ARM=0x080000c0,THUMB=0x08000100,UNPROVEN=0x08000110,RAM=0x02000000;
    private static void eq(Object want,Object got,String label){
        if(!want.equals(got))throw new AssertionError(label+": expected "+want+", got "+got);
    }
    private static final class Window implements CpuCheckpoint.Window{
        final Game game;
        int now,deadline=Integer.MAX_VALUE,breakAt=-1;
        Window(Game game){this.game=game;}
        public boolean admit(int key,int cycles){return cycles<=deadline-now;}
        public boolean retired(Cursor pc,int cycles){
            eq(pc.pc,game.R[15],"externally presented architectural PC");
            eq(pc.thumb,(game.CPSR&32)!=0,"ISA observed at retirement");
            now+=cycles;return now==breakAt;
        }
    }
    private static void setup(Game g){
        g.R[0]=11;g.R[1]=RAM;g.R[2]=THUMB|1;g.R[3]=RAM+0x20;
    }
    private static void frameClock(){
        Game g=new Game(new byte[0]);setup(g);
        g.enableExperimentalTimedRamDma();
        g.enableExperimentalCpuCheckpoints(Program::runCheckpoint);
        // Make 4 ARM instructions occupy 1004..1008 and request a resident
        // DMA at the HBlank at 1006. It acquires the bus exactly at BX retire.
        g.cycle=1004;
        int src=0x03000200;
        g.wh(src,0x3333);g.wh(0x04000004,0x10);
        g.ww(0x040000c8,src);g.ww(0x040000cc,RAM);g.ww(0x040000d0,0xe0000001);
        final int[] seen={0};
        g.blockObserver=k->{
            if(k!=(THUMB|1)||seen[0]++!=0)return;
            eq(0x3333,g.rw(RAM),"DMA store precedes first Thumb instruction");
            eq(0x402,g.ldrh(0x04000202),"HBlank and completion IF remain visible");
            // IWRAM halfword read (1), EWRAM halfword write (3), plus activation/setup/finish.
            eq(1014,g.cycle,"CPU resumes at completion of the shared-bus transfer");
        };
        g.stepLogicFrame(300000);
        eq(1,seen[0],"exact first Thumb checkpoint dispatch");
        eq(0x3333,g.rw(RAM),"ARM store was not replayed after DMA");
        eq(12,g.rw(RAM+4),"ARM successor executed");
        eq(13,g.rw(RAM+0x24),"Thumb successor executed");
        eq(1,g.serial,"device clock completed one frame");

        Game after=new Game(new byte[0]);setup(after);
        after.cycle=Game.FRAME-2;
        after.enableExperimentalCpuCheckpoints(Program::runCheckpoint);
        after.stepLogicFrame(2);
        eq(ARM+8,after.R[15],"frame ends at a precise inner block checkpoint");
        eq(0,after.rw(RAM+4),"pending store did not cross frame edge");
        after.ww(RAM,0x4444);
        after.stepLogicFrame(300000);
        eq(0x4444,after.rw(RAM),"next frame resumed without repeating prefix");
        eq(12,after.rw(RAM+4),"next frame retired pending store");
        eq(2,after.serial,"both frames ran");

        Game irq=new Game(new byte[0]);setup(irq);
        irq.wh(0x04000208,1);
        irq.enableExperimentalCpuCheckpoints(Program::runCheckpoint);
        try{
            irq.stepLogicFrame(10);
            throw new AssertionError("prototype accepted an IRQ-enabled CPU");
        }catch(IllegalStateException expected){
            if(!expected.getMessage().contains("IRQ/BIOS no disponible"))throw expected;
        }
        eq(0,irq.rw(RAM),"no checkpoint effects when IRQ mode is refused");
    }
    public static void main(String[] args){
        Game g=new Game(new byte[0]);setup(g);
        CpuCheckpoint cpu=new CpuCheckpoint(Cursor.dispatch(ARM,false));
        Window clock=new Window(g);clock.deadline=0;
        int initialPc=g.R[15];
        eq(Result.YIELDED,Program.runCheckpoint(g,cpu,clock),"zero window denies first instruction");
        eq(0,g.rw(RAM),"zero window does not commit first store");
        eq(initialPc,g.R[15],"no PC mutation before admission");
        clock.deadline=2;
        eq(Result.YIELDED,Program.runCheckpoint(g,cpu,clock),"budget yields before second store");
        eq(ARM+8,cpu.next().pc,"exact ARM next PC");
        eq(11,g.rw(RAM),"completed prefix store");
        eq(0,g.rw(RAM+4),"deferred store has no effect");
        g.ww(RAM,116);
        eq(Result.YIELDED,Program.runCheckpoint(g,cpu,clock),"retry can't start");
        eq(116,g.rw(RAM),"retry does not repeat previous store");
        clock.deadline=32;
        eq(Result.BLOCK_DONE,Program.runCheckpoint(g,cpu,clock),"resumed ARM body");
        eq(116,g.rw(RAM),"resumed block does not repeat prefix");
        eq(12,g.rw(RAM+4),"deferred store executes after resume");
        eq(THUMB|1,cpu.next().key(),"generated BX interworking");
        clock.breakAt=5;
        eq(Result.YIELDED,Program.runCheckpoint(g,cpu,clock),"callback requests boundary after Thumb store");
        eq(THUMB+2,cpu.next().pc,"Thumb halfword checkpoint");
        eq(0,g.rw(RAM+0x24),"later Thumb store deferred");
        g.ww(RAM+0x20,117);
        eq(Result.BLOCK_DONE,Program.runCheckpoint(g,cpu,clock),"Thumb block completed");
        eq(117,g.rw(RAM+0x20),"Thumb prefix not replayed");
        eq(13,g.rw(RAM+0x24),"Thumb successor effects");
        eq(THUMB+7,cpu.next().key(),"Thumb terminal branch mode and PC");

        Game miss=new Game(new byte[0]);setup(miss);
        try{
            Program.runCheckpoint(miss,new CpuCheckpoint(Cursor.dispatch(THUMB,true)),new Window(miss));
            throw new AssertionError("Thumb cursor with ARM CPSR accepted");
        }catch(IllegalArgumentException expected){
            if(!expected.getMessage().contains("instruction-set"))throw expected;
        }
        Window fallbackClock=new Window(miss);
        CpuCheckpoint incomplete=new CpuCheckpoint(Cursor.dispatch(UNPROVEN,false));
        eq(Result.MISSING,Program.runCheckpoint(miss,incomplete,fallbackClock),"mixed block refused entirely");
        eq(11,miss.R[0],"legacy prefix not run implicitly");
        eq(0,miss.rw(RAM+8),"automatic fallback must not run store");
        eq(0,fallbackClock.now,"miss does not charge");
        if(Program.run(miss,UNPROVEN)<=0)throw new AssertionError("legacy dispatch should remain available");
        eq(42,miss.rw(RAM+8),"explicit legacy dispatch stays independent");
        frameClock();
        System.out.println("PASS generated ARM/Thumb checkpoint deferral and resume, BX, PC, isolated fallback, shared DMA clock, and frame-boundary resume");
    }
}
