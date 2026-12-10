package com.gba2apk.game;

import java.lang.reflect.Method;

public final class RamPackedObjDmaProbe {
    private static final int SCRATCH=0x02001000, TILE=0x06010020, DMA3CNT_H=0x040000de;
    private static void equal(int actual,int want,String label){
        if(actual!=want)throw new AssertionError(label+": "+Integer.toHexString(actual)+" != "+Integer.toHexString(want));
    }
    private static void tile(Game g,int control){
        for(int i=0;i<32;i++)equal(g.rb(TILE+i),control==0?0x22:i<16?0x11:0,"tile "+i);
        equal(g.rw(TILE-4),0x19a85d42,"left of tile");equal(g.rw(TILE+32),0xde0f2183,"right of tile");
        equal(g.rw(SCRATCH-4),0x18273645,"left of buffer");equal(g.rw(SCRATCH+32),0x54637281,"right of buffer");
    }
    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected translated Java without ROM");
        Method advance=Game.class.getDeclaredMethod("advance",int.class);advance.setAccessible(true);
        for(int control=0;control<3;control++){
            Game g=new Game(new byte[0]);
            g.wh(0x04000000,0x1020);
            g.ww(TILE-4,0x19a85d42);g.ww(TILE+32,0xde0f2183);
            g.ww(SCRATCH-4,0x18273645);g.ww(SCRATCH+32,0x54637281);
            for(int i=0;i<32;i+=4)g.ww(TILE+i,0x22222222);
            g.R[0]=control;g.R[15]=Program.ENTRY;g.CPSR=0x1f;
            boolean stopped=false;
            for(int i=0;i<8;i++){
                int pc=g.R[15];
                if(Program.run(g,pc)==0)throw new AssertionError("translation missing");
                if(g.R[15]==pc){stopped=true;break;}
            }
            if(!stopped)throw new AssertionError("guest did not reach terminal loop");
            for(int i=0;i<32;i++)equal(g.rb(SCRATCH+i),i<16?0x11:0,"decoded byte "+i);
            equal(g.rh(DMA3CNT_H)&0x8000,control==0?0:0x8000,"armed DMA");
            advance.invoke(g,1005);tile(g,0);
            advance.invoke(g,1);tile(g,control);
            equal(g.rh(DMA3CNT_H)&0x8000,0,"HBlank DMA one-shot latched");
            g.ww(SCRATCH,0x7382810a);
            advance.invoke(g,1232);tile(g,control);
        }
        System.out.println("PASS translated dynamic RLE → one-shot HBlank DMA, 16/32 bit, inactive control and neighbor guards");
    }
}
