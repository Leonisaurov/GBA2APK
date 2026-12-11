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
    private static void rejectedWordIsAtomic()throws Exception{
        Game g=new Game(new byte[0]);setup(g);
        g.enableExperimentalTimedRamDma();
        g.cycle=1005;
        int src=0x03000200;
        g.wh(src,0x2222);
        g.ww(0x040000c8,src);g.ww(0x040000cc,RAM);g.ww(0x040000d0,0xe0000001);
        java.lang.reflect.Method advance=Game.class.getDeclaredMethod("advance",int.class);
        advance.setAccessible(true);advance.invoke(g,1);
        g.R[15]=0x08000120;g.R[1]=0x040000d0;g.R[0]=0xa0000005;
        g.enableExperimentalCpuCheckpoints(Program::runCheckpoint);
        try{
            g.stepLogicFrame(4);
            throw new AssertionError("pending DMA retarget must not retire");
        }catch(IllegalStateException expected){
            if(!expected.getMessage().contains("DMA")&&!expected.getMessage().contains("checkpoint"))throw expected;
        }
        eq(1,g.io[0xd0]&255,"rejected word leaves lower DMA count unchanged");
        eq(0xe000,g.ldrh(0x040000d2),"rejected word leaves upper DMA control unchanged");
        eq(0x08000120,g.R[15],"rejected word does not publish a pipelined PC");
        eq(1006,g.cycle,"rejected word does not charge instruction");
        g.R[1]=RAM+8;g.stepLogicFrame(300000);
        eq(0xa0000005,g.rw(RAM+8),"same outstanding checkpoint can be retried on safe memory");
        eq(0x2222,g.rw(RAM),"pending DMA used the original one-halfword configuration");
        eq(0,g.ldrh(RAM+2),"no transfer corruption from failed store");
    }
    private static void mmioWindowAndDividers(){
        int[] dividers={1,64,256,1024};
        for(int rate=0;rate<dividers.length;rate++){
            for(int early=0;early<=1&&early<dividers[rate];early++){
                Game g=new Game(new byte[0]);setup(g);
                g.R[15]=0x08000120;g.R[1]=0x04000100;g.R[0]=((0xc0|rate)<<16)|0xffff;
                g.cycle=Game.FRAME-dividers[rate]+early;
                g.enableExperimentalCpuCheckpoints(Program::runCheckpoint);
                g.stepLogicFrame(2000);
                eq(early==0?8:0,g.ldrh(0x04000202)&8,"timer enabled by checkpoint at divisor "+dividers[rate]);
            }
        }
    }
    private static void rejectedSioDoesNotSend(){
        Game g=new Game(new byte[0]);setup(g);
        final int[] requests={0};
        g.wh(0x0400012a,0x1357);g.wh(0x04000128,0x2000);
        g.attachMultiplayer(false,new MultiplayerSession.Mailbox(){
            boolean hello=true;
            public boolean isOpen(){return true;}
            public boolean offer(byte[] data){if(data[1]==2)requests[0]++;return true;}
            public byte[] poll(){
                if(!hello)return null;
                hello=false;
                return new byte[]{1,1,1,0,0,0,0,0,0,0};
            }
        });
        g.R[15]=0x08000120;g.R[1]=0x04000128;g.R[0]=0xaaaa2080;
        g.enableExperimentalCpuCheckpoints(Program::runCheckpoint);
        try{
            g.stepLogicFrame(4);
            throw new AssertionError("unproven SIO word retired");
        }catch(IllegalStateException expected){
            if(!expected.getMessage().contains("no atómico"))throw expected;
        }
        eq(0,requests[0],"no outgoing start-round request from rejected checkpoint");
        eq(0x1357,g.ldrh(0x0400012a),"rejected checkpoint leaves SIO send unchanged");
        eq(0x08000120,g.R[15],"rejected SIO word leaves architectural PC unchanged");
        eq(0,g.cycle,"rejected SIO word does not consume clock");
    }
    private static void thumbWordPreflight(){
        Game g=new Game(new byte[0]);setup(g);
        g.R[15]=THUMB;g.CPSR|=Game.CPSR_T;
        g.R[3]=0x04000209; // Aligns to IME, outside the allowed checkpoint MMIO words.
        g.R[0]=1;
        CpuCheckpoint cpu=new CpuCheckpoint(Cursor.dispatch(THUMB,true));
        Window clock=new Window(g);
        try{
            Program.runCheckpoint(g,cpu,clock);
            throw new AssertionError("disallowed Thumb word retired");
        }catch(IllegalStateException expected){
            if(!expected.getMessage().contains("no atómico"))throw expected;
        }
        eq(0,g.ldrh(0x04000208),"rejected Thumb word leaves IME disabled");
        eq(THUMB,g.R[15],"rejected Thumb word leaves PC at the original instruction");
        eq(THUMB,cpu.next().pc,"rejected Thumb word leaves checkpoint outstanding");
        eq(0,clock.now,"rejected Thumb word consumes no instruction cycles");
        g.R[3]=RAM+0x23; // Same opcode must still use the word-aligned RAM bus address.
        eq(Result.BLOCK_DONE,Program.runCheckpoint(g,cpu,clock),"Thumb retry on safe memory");
        eq(1,g.rw(RAM+0x20),"unaligned Thumb word store aligned by bus");
        eq(2,g.rw(RAM+0x24),"unaligned Thumb word store with decoded offset aligned by bus");
    }
    private static void armWordOtherBaseAndAlignment(){
        Game g=new Game(new byte[0]);setup(g);
        int site=0x08000128;
        g.R[15]=site;g.R[4]=0x12345678;g.R[5]=RAM+0x13;
        g.R[2]=ARM+2;  // an even address in ARM mode aligns down to a word
        CpuCheckpoint cpu=new CpuCheckpoint(Cursor.dispatch(site,false));
        Window clock=new Window(g);
        eq(Result.BLOCK_DONE,Program.runCheckpoint(g,cpu,clock),"ARM STR r4,[r5] with BX");
        eq(0x12345678,g.rw(RAM+0x10),"ARM store uses decoded base and source");
        eq(ARM,cpu.next().key(),"ARM BX rounds raw bit 1 down");
        eq(2,clock.now,"store and branch retire once");
    }
    private static void missingCheckpointNeverFallsBack(){
        Game g=new Game(new byte[0]);setup(g);g.R[15]=UNPROVEN;
        g.enableExperimentalCpuCheckpoints(Program::runCheckpoint);
        try{
            g.stepLogicFrame(4);
            throw new AssertionError("Game ran legacy fallback for missing checkpoint");
        }catch(IllegalStateException expected){
            if(!expected.getMessage().contains("bloque sin checkpoints experimentales PC=8000110"))throw expected;
        }
        eq(11,g.R[0],"legacy ALU prefix was not dispatched");
        eq(0,g.rw(RAM+8),"legacy RAM store was not dispatched");
        eq(0,g.cycle,"missing block does not advance");
    }
    public static void main(String[] args)throws Exception{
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
        frameClock();rejectedWordIsAtomic();mmioWindowAndDividers();rejectedSioDoesNotSend();thumbWordPreflight();armWordOtherBaseAndAlignment();missingCheckpointNeverFallsBack();
        System.out.println("PASS generated ARM/Thumb checkpoint deferral and resume, BX, PC, isolated fallback, shared DMA clock, frame-boundary resume, atomic MMIO refusal, and timer dividers");
    }
}
