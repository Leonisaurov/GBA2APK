package com.gba2apk.game;

import java.lang.reflect.Method;

public final class TimedDmaProbe {
    private static final int IO=0x04000000,IF=IO+0x202,LINE=1232,FRAME=228*LINE;
    private static final int SRC=0x02000100,DST=0x02002000;
    private static Method advance;
    private static void eq(int want,int got,String label){
        if(want!=got)throw new AssertionError(label+": got "+Integer.toHexString(got)+", wanted "+Integer.toHexString(want));
    }
    private static void run(Game g,int cycles)throws Exception{advance.invoke(g,cycles);}
    private static int control(int i){return IO+0xba+i*12;}
    private static void start(Game g,int i,int src,int dst,int count,int ctrl){
        int p=control(i);
        g.ww(p-10,src);g.ww(p-6,dst);g.ww(p-2,count|(ctrl<<16));
    }
    private static void immediate(){
        for(int channel=0;channel<4;channel++)for(int width:new int[]{2,4}){
            Game g=new Game(new byte[0]);
            for(int j=0;j<3;j++){
                if(width==2)g.wh(SRC+j*2,0x1100+j);
                else g.ww(SRC+j*4,0x55441100+j);
            }
            // Misaligned programmed addresses are rounded to transfer width.
            // Source decrements, destination increments, repeat does not
            // keep an immediate transfer enabled.
            int base=width==2?0x1100:0x55441100;
            start(g,channel,SRC+3*width-1,DST+width-1,3,0xc280|(width==4?0x400:0));
            for(int j=0;j<3;j++)eq(base+2-j,width==2?g.ldrh(DST+j*2):g.rw(DST+j*4),"descending source");
            eq(0,width==2?g.ldrh(DST+3*width):g.rw(DST+3*width),"no overrun");
            eq(0,g.ldrh(control(channel))&0x8000,"immediate ignores repeat");
            eq(0x100<<channel,g.ldrh(IF),"immediate IRQ channel");
        }
    }
    private static void oneVBlank()throws Exception{
        Game g=new Game(new byte[0]);
        g.wh(SRC,0x4fa3);g.wh(IO+4,8);
        start(g,2,SRC,DST,1,0xd000);
        run(g,159*LINE);
        eq(0,g.ldrh(DST),"VBlank trigger must not occur in visible region");
        run(g,2*LINE);
        eq(0x4fa3,g.ldrh(DST),"VBlank copy");
        eq(0x401,g.ldrh(IF),"VBlank requested both IRQ sources");
        g.wh(IF,0x401);g.wh(DST,0x7777);g.wh(SRC,0x5555);
        run(g,FRAME);
        eq(0x7777,g.ldrh(DST),"one-shot channel must stay disabled");
        eq(1,g.ldrh(IF),"no repeated DMA IRQ");
    }
    private static void repeatedHBlank()throws Exception{
        Game g=new Game(new byte[0]);
        for(int i=0;i<162;i++)g.wh(SRC+2*i,0x1200+i);
        // Destination reload (mode 3) resets the address on repeat.
        start(g,1,SRC,DST,1,0xe260);
        run(g,500);
        eq(0,g.ldrh(DST),"not triggered at middle of visible scanline");
        run(g,2*LINE-500);
        eq(0x1201,g.ldrh(DST),"source advances but destination reloads");
        eq(0,g.ldrh(DST+2),"must not increment across repeated triggers");
        eq(0x200,g.ldrh(IF),"DMA IRQ pending");
        run(g,158*LINE);
        eq(0x129f,g.ldrh(DST),"last visible line");
        g.wh(IF,0x200);
        run(g,68*LINE);
        eq(0x129f,g.ldrh(DST),"HBlank DMA must not fire during VBlank");
        eq(0,g.ldrh(IF),"no transfer from VBlank scanlines");
        run(g,LINE);
        eq(0x12a0,g.ldrh(DST),"resumes after frame wraps");
    }
    private static void partitionInvariant()throws Exception{
        Game split=new Game(new byte[0]),batch=new Game(new byte[0]);
        for(Game g:new Game[]{split,batch}){
            run(g,FRAME-16);
            g.wh(SRC,0x3210);
            start(g,0,SRC,DST,1,0xe000);
        }
        run(split,16);run(split,LINE);
        run(batch,16+LINE);
        eq(0x3210,split.ldrh(DST),"transfer on first scanline in split clock update");
        eq(split.ldrh(DST),batch.ldrh(DST),"frame wrap cannot change a transfer when cycles are batched");
        eq(split.ldrh(IF),batch.ldrh(IF),"frame wrap cannot change the DMA IRQ when cycles are batched");
    }
    private static void deviceDeadlinePartition()throws Exception{
        Game split=new Game(new byte[0]),batch=new Game(new byte[0]);
        for(Game g:new Game[]{split,batch}){
            // HBlank DMA enables timer 0 and its cascaded successor; timer 0
            // starts at fffe, overflows after two clocks, and cascades IRQ1.
            g.ww(SRC,0x00c0fffe);g.ww(SRC+4,0x00c4ffff);
            start(g,2,SRC,IO+0x100,2,0xa400);
            g.wh(IO+4,0x10);
        }
        run(split,1005);eq(0,split.ldrh(IO+0x102),"timer disabled before HBlank");
        run(split,1);eq(0xfffe,split.ldrh(IO+0x100),"timer starts on HBlank");
        eq(2,split.ldrh(IF),"only HBlank IRQ before timer runs");
        run(split,1);eq(0xffff,split.ldrh(IO+0x100),"first timer increment");
        run(split,2);run(batch,1009);
        for(Game g:new Game[]{split,batch}){
            eq(0xffff,g.ldrh(IO+0x100),"three cycles since timer enable");
            eq(0xffff,g.ldrh(IO+0x104),"cascade reload at first overflow");
            eq(0x1a,g.ldrh(IF),"HBlank and both timer IRQs, regardless of host chunking");
        }
    }
    private static void deviceDeadlineTies()throws Exception{
        for(int offset:new int[]{-1,0,1}){
            Game g=new Game(new byte[0]);
            g.ww(IO+0x100,0x00c00000|(65536-(1006+offset)));
            g.wh(IO+4,0x10);
            g.wh(SRC,8);
            start(g,2,SRC,IF,1,0xa000);
            // The HBlank DMA acknowledges timer IF at cycle 1006. A timer
            // overflow one cycle later must survive, earlier or tied must not.
            run(g,1007);
            eq(offset>0?10:2,g.ldrh(IF),"timer IF ordering at HBlank offset "+offset);
        }
    }
    private static void displaySynchronization()throws Exception{
        final int vram=0x06000800,flags=0x800,lines=160,count=3;
        Game g=new Game(new byte[0]);
        for(int i=0;i<lines*count;i++)g.wh(SRC+2*i,0x6400+i);
        g.wh(vram-2,0x1212);g.wh(vram+2*lines*count,0x3434);
        // Same timing selector on channel zero must not become a DMA3 event.
        start(g,0,SRC,DST,1,0xb200);
        start(g,3,SRC,vram,count,0xf200);
        run(g,2*LINE);
        eq(0,g.ldrh(vram),"display DMA must skip scanlines zero and one");
        eq(0,g.ldrh(IF),"no display DMA interrupt before scanline two");
        run(g,LINE);
        eq(0x6402,g.ldrh(vram+4),"first display row has the programmed count");
        eq(0,g.ldrh(vram+6),"only one row per trigger");
        eq(flags,g.ldrh(IF),"display DMA requests the channel three interrupt");
        g.wh(IF,flags);
        run(g,159*LINE);
        for(int i=0;i<lines*count;i++)eq(0x6400+i,g.ldrh(vram+2*i),"display row data");
        eq(0x1212,g.ldrh(vram-2),"neighbor before display range");
        eq(0x3434,g.ldrh(vram+2*lines*count),"neighbor after display range");
        eq(0,g.ldrh(DST),"custom timing on DMA0 did not copy");
        eq(0,g.ldrh(control(3))&0x8000,"display DMA stops after line 161 despite repeat");
        eq(flags,g.ldrh(IF),"repeat requests IRQ again");
        g.wh(IF,flags);g.wh(SRC,0x9999);
        run(g,FRAME);
        eq(0x6400,g.ldrh(vram),"disabled display DMA must not transfer across frames");
        eq(0,g.ldrh(IF),"no new interrupt without rearming");
        start(g,3,SRC,vram,1,0xb200);
        run(g,(228-162+3)*LINE);
        eq(0x9999,g.ldrh(vram),"rearming during blanking uses new starting addresses");
        eq(0x6401,g.ldrh(vram+2),"rearm selects new transfer count");
    }
    private static void specialTriggersStaySeparate()throws Exception{
        Game g=new Game(new byte[0]);
        g.ww(SRC,0x1c345678);g.ww(SRC+4,0x91234567);
        // External request mode is not a request from the display.
        start(g,3,SRC,DST,1,0xf800);
        run(g,3*LINE);
        eq(0,g.rw(DST),"display clock cannot assert Game Pak DREQ");
        g.wh(control(3),0);
        run(g,FRAME-3*LINE);
        start(g,3,SRC,DST,2,0xf400);
        run(g,3*LINE);
        eq(0x1c345678,g.rw(DST),"32-bit display copy first word");
        eq(0x91234567,g.rw(DST+4),"32-bit display copy second word");
        g.wh(IF,0x800);
        run(g,LINE);
        eq(0,g.ldrh(IF),"non-repeating display transfer only fires once");
        eq(0,g.ldrh(control(3))&0x8000,"one-shot display transfer disabled");
    }
    private static void experimentalRamBeats()throws Exception{
        final int src=0x03000200,dst=0x03001000,ctrl=control(2);
        for(int count:new int[]{4,240}){
            Game g=new Game(new byte[0]);g.enableExperimentalTimedRamDma();
            for(int i=0;i<count;i++)g.wh(src+2*i,1+i);
            g.wh(IO+4,0x10);start(g,2,src,dst,count,0xe000);
            run(g,1010);eq(0,g.ldrh(dst),"not before first beat");
            eq(2,g.ldrh(IF),"HBlank IRQ independent of DMA completion");
            run(g,1);eq(1,g.ldrh(dst),"first beat");eq(0,g.ldrh(dst+2),"second beat pending");
            run(g,221);
            int transferred=Math.min(111,count);
            eq(transferred,g.ldrh(dst+2*(transferred-1)),"sample at next scanline start");
            eq(0,g.ldrh(dst+2*transferred),"no future beat on new line");
            if(count>111){
                eq(0x8000,g.ldrh(ctrl)&0x8000,"still in flight crossing line");
                eq(2,g.ldrh(IF),"DMA IRQ still pending completion");
                run(g,258);
            }
            eq(count,g.ldrh(dst+2*(count-1)),"last word reached RAM");
            eq(0x402,g.ldrh(IF),"completion requests DMA IRQ");
            eq(0,g.ldrh(ctrl)&0x8000,"completion disables one-shot");
        }
        Game repeat=new Game(new byte[0]);repeat.enableExperimentalTimedRamDma();
        repeat.ww(SRC,0x22114433);repeat.ww(SRC+4,0x66558877);
        start(repeat,2,SRC,dst,1,0xa660);
        run(repeat,1015);eq(0,repeat.rw(dst),"32-bit EWRAM latency before first write");
        run(repeat,1);eq(0x22114433,repeat.rw(dst),"32-bit EWRAM to IWRAM write");
        run(repeat,LINE);eq(0x66558877,repeat.rw(dst),"repeat advances source and reloads destination");
        eq(0,repeat.rw(dst+4),"repeat must not advance the reloaded destination");
        eq(0x8000,repeat.ldrh(ctrl)&0x8000,"repeat remains enabled");
        Game vblank=new Game(new byte[0]);vblank.enableExperimentalTimedRamDma();
        vblank.wh(src,245);start(vblank,0,src,dst,1,0xd000);
        run(vblank,160*LINE+4);eq(0,vblank.ldrh(dst),"VBlank launch latency");
        run(vblank,1);eq(245,vblank.ldrh(dst),"VBlank first write");
        eq(0,vblank.ldrh(IF),"no IRQ until post-write completion");
        run(vblank,1);eq(0x100,vblank.ldrh(IF),"VBlank DMA0 completion interrupt");
        Game pending=new Game(new byte[0]);pending.enableExperimentalTimedRamDma();
        pending.wh(src,123);start(pending,2,src,dst,1,0xa000);run(pending,1006);
        pending.wh(ctrl,0);run(pending,10);eq(0,pending.ldrh(dst),"cancel during activation lead");
        // Unmodeled destinations retain old behavior, even within the opt-in.
        Game legacy=new Game(new byte[0]);legacy.enableExperimentalTimedRamDma();
        legacy.wh(src,111);start(legacy,2,src,0x06000000,1,0xa000);run(legacy,1006);
        eq(111,legacy.ldrh(0x06000000),"VRAM remains on existing fallback");
        Game cpu=new Game(new byte[0]);cpu.enableExperimentalTimedRamDma();
        cpu.wh(src,187);start(cpu,2,src,dst,1,0xe000);
        run(cpu,1008);eq(0,cpu.ldrh(dst),"DMA owns bus before first write");
        final int[] seen={0};
        cpu.blockObserver=k->{if(seen[0]++!=0)return;
            eq(187,cpu.ldrh(dst),"CPU dispatch must wait for occupied DMA bus");
            eq(0x400,cpu.ldrh(IF),"CPU dispatch sees completion IF");
            eq(1012,cpu.cycle,"CPU dispatch resumes at DMA completion");
        };
        cpu.stepLogicFrame(700000);if(seen[0]==0)throw new AssertionError("CPU never resumed");
    }
    // Base regions: Nintendo AGB Programming Manual §§3.2, 12.
    // Base wait table: https://github.com/mgba-emu/mgba/blob/master/src/gba/memory.c
    // Event boundaries below test our model, not a console measurement.
    private static void experimentalVBlankVideoDma()throws Exception{
        final int blank=160*LINE,src=0x03000200,pram=0x05000100,vram=0x06001000;
        Game palette=new Game(new byte[0]);
        palette.wh(src,0x1234);palette.wh(src+2,0x5678);
        palette.wh(pram-2,0x1555);palette.wh(pram+4,0x2222);
        palette.enableExperimentalTimedVideoDma();
        start(palette,1,src,pram,2,0xd000);
        palette.ww(control(1)-6,pram+0x80); // enabled DMA uses old destination latch
        palette.wh(control(1)-2,4); // and count from before the rising enable
        run(palette,blank+4);eq(0,palette.ldrh(pram),"palette has no premature write");
        run(palette,1);eq(0x1234,palette.ldrh(pram),"palette first 16-bit beat");
        eq(0,palette.ldrh(pram+2),"palette second beat still pending");
        run(palette,2);eq(0x5678,palette.ldrh(pram+2),"palette second 16-bit beat");
        eq(0,palette.ldrh(IF),"IRQ cannot precede modeled finish");
        run(palette,1);eq(0x200,palette.ldrh(IF),"palette finish requests DMA1 IRQ");
        eq(0,palette.ldrh(pram+0x80),"new MMIO destination did not replace latch");
        eq(0x1555,palette.ldrh(pram-2),"palette guard before");
        eq(0x2222,palette.ldrh(pram+4),"palette guard after");

        Game tiles=new Game(new byte[0]);tiles.enableExperimentalTimedVideoDma();
        tiles.ww(SRC,0x13572468);tiles.ww(SRC+4,0x357968ae);
        start(tiles,3,SRC+4,vram,2,0xd4a0);
        run(tiles,blank+10);eq(0,tiles.rw(vram),"VRAM before first unit (6+2, lead 3)");
        run(tiles,1);eq(0x357968ae,tiles.rw(vram),"VRAM first word");
        eq(0,tiles.rw(vram-4),"decremented word still pending");
        run(tiles,8);eq(0x13572468,tiles.rw(vram-4),"VRAM second word");
        eq(0,tiles.ldrh(IF),"VRAM IRQ not early");
        run(tiles,1);eq(0x800,tiles.ldrh(IF),"VRAM finish requests DMA3 IRQ");
    }

    private static void experimentalVideoAdmissionNegatives()throws Exception{
        final int blank=160*LINE,src=0x03000200,pram=0x05000100,vram=0x06001000;
        Game mixed=new Game(new byte[0]);mixed.enableExperimentalTimedVideoDma();
        mixed.wh(src,0x777);start(mixed,0,src,pram,1,0xd000);start(mixed,1,src,DST,1,0xd000);
        run(mixed,blank);
        eq(0x777,mixed.ldrh(pram),"competing DMA cannot admit video timing");
        eq(0,mixed.ldrh(DST),"existing RAM timing is unchanged");
        run(mixed,8);eq(0x777,mixed.ldrh(DST),"RAM contender still completes");

        Game bothVideo=new Game(new byte[0]);bothVideo.enableExperimentalTimedVideoDma();
        bothVideo.wh(src,0x124);bothVideo.wh(src+2,0x235);
        start(bothVideo,0,src,pram,1,0x9000);start(bothVideo,3,src+2,vram,1,0x9000);
        run(bothVideo,blank);
        eq(0x124,bothVideo.ldrh(pram),"first legacy contender commits");
        eq(0x235,bothVideo.ldrh(vram),"second also falls back even after first completed atomically");

        Game hblank=new Game(new byte[0]);hblank.enableExperimentalTimedVideoDma();
        hblank.wh(src,0x777);start(hblank,2,src,vram,1,0xa000);run(hblank,1006);
        eq(0x777,hblank.ldrh(vram),"visible HBlank contention remains unmodeled");

        Game mirror=new Game(new byte[0]);mirror.enableExperimentalTimedVideoDma();
        mirror.wh(src,0x555);mirror.wh(src+2,0x666);
        start(mirror,2,src,0x050003fe,2,0x9000);run(mirror,blank);
        eq(0x555,mirror.ldrh(0x050003fe),"physical end crossing declined");
        eq(0x666,mirror.ldrh(0x05000000),"existing mirror path preserved");

        Game late=new Game(new byte[0]);late.wh(src,0x333);
        start(late,2,src,pram,1,0x9000);late.enableExperimentalTimedVideoDma();
        run(late,blank);eq(0x333,late.ldrh(pram),"missing initial count latch rejects timed plan");

        Game repeating=new Game(new byte[0]);repeating.enableExperimentalTimedVideoDma();
        repeating.wh(src,0x222);start(repeating,2,src,pram,1,0x9260);
        run(repeating,blank);eq(0x222,repeating.ldrh(pram),"repeat/reload policy remains legacy");

        Game opaque=new Game(new byte[0]);opaque.enableExperimentalTimedVideoDma();
        java.lang.reflect.Field missing=Game.class.getDeclaredField("missingIwram");
        missing.setAccessible(true);
        java.util.BitSet absent=new java.util.BitSet();
        absent.set(src&0x7fff,(src&0x7fff)+2);
        missing.set(opaque,absent);
        start(opaque,2,src,pram,1,0x9000);
        try{
            run(opaque,blank);
            throw new AssertionError("unmaterialized source entered timed DMA");
        }catch(java.lang.reflect.InvocationTargetException expected){
            if(!expected.getCause().getMessage().contains("dato IWRAM no convertido"))throw expected;
        }
        eq(0,opaque.ldrh(pram),"opaque source does not write palette");

        Game tooLong=new Game(new byte[0]);tooLong.enableExperimentalTimedVideoDma();
        tooLong.wh(src,0x444);start(tooLong,3,src,pram,0,0x9140);
        run(tooLong,blank);eq(0x444,tooLong.ldrh(pram),"duration beyond VBlank declined");
    }
    private static void translatedRegisterProgramming(){
        Game g=new Game(new byte[0]);
        g.wh(SRC,0x1111);g.wh(SRC+2,0x2222);
        g.R[0]=SRC;g.R[1]=DST;g.R[2]=0xf0000002;g.R[3]=control(3)-10;
        g.stepLogicFrame(700000);
        eq(0x22221111,g.rw(DST),"translated ARM instruction programs the entire DMA3 transfer");
        eq(0x800,g.ldrh(IF),"translated register path requests IRQ");
    }
    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached generated runtime required");
        advance=Game.class.getDeclaredMethod("advance",int.class);advance.setAccessible(true);
        immediate();oneVBlank();repeatedHBlank();partitionInvariant();deviceDeadlinePartition();deviceDeadlineTies();
        displaySynchronization();specialTriggersStaySeparate();translatedRegisterProgramming();experimentalRamBeats();experimentalVBlankVideoDma();experimentalVideoAdmissionNegatives();
        System.out.println("PASS DMA on four channels, timed transfers, 160 display DMA rows, DREQ separation, translated ARM register writes, opt-in RAM arbitration and conservative VBlank PRAM/VRAM timing");
    }
}
