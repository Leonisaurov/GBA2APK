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
        displaySynchronization();specialTriggersStaySeparate();translatedRegisterProgramming();
        System.out.println("PASS DMA on four channels, timed transfers, 160 display DMA rows, DREQ separation and translated ARM register writes");
    }
}
