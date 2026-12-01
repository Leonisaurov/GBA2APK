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
    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached generated runtime required");
        advance=Game.class.getDeclaredMethod("advance",int.class);advance.setAccessible(true);
        immediate();oneVBlank();repeatedHBlank();partitionInvariant();
        System.out.println("PASS DMA on four channels, 16/32-bit direction, alignment, IRQ, HBlank frame wrap and one-shot VBlank");
    }
}
