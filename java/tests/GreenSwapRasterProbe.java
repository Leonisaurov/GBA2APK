package com.gba2apk.game;

public final class GreenSwapRasterProbe {
    private static final int IO=0x04000000,VRAM=0x06000000,RAM=0x02000200;
    private static int color(int x){return (x&1)==0?0x001f:0x7fe0;}
    // Two dissimilar patterns also keep the last sampled line distinct
    // from the register written by DMA after drawing that line.
    private static int enabled(int row,int frame){
        if(row==0)return frame==0?0:1;
        return frame==0?(row%7<3?1:0):(row%11>=5?1:0);
    }
    public static void main(String[] args){
        Game g=new Game(new byte[0]);
        g.wh(IO,0x403);
        g.wh(IO+0x20,256);
        g.wh(IO+0x26,256);
        for(int y=0;y<160;y++)for(int x=0;x<240;x++)g.wh(VRAM+2*(y*240+x),color(x));
        for(int frame=0;frame<2;frame++){
            g.wh(IO+0xba,0);
            g.wh(IO+2,enabled(0,frame));
            for(int y=1;y<160;y++)g.wh(RAM+2*(y-1),0x8420|enabled(y,frame));
            g.wh(RAM+318,enabled(159,frame)^1);
            g.ww(IO+0xb0,RAM);
            g.ww(IO+0xb4,IO+2);
            g.ww(IO+0xb8,0xa2400001); // DMA0, HBlank, repeat, fixed destination, 16bit.
            g.stepFrame(700000);
            int[] actual=g.pixels();
            for(int y=0;y<160;y++)for(int x=0;x<240;x++){
                int p=actual[y*240+x],expected=(color(x)&~0x3e0)|(color(x^enabled(y,frame))&0x3e0);
                int rgb15=(p>>>19&31)|((p>>>11&31)<<5)|((p>>>3&31)<<10);
                if(expected!=rgb15)throw new AssertionError("wrong line "+y+" x="+x+" frame="+frame);
            }
            if((g.rh(IO+2)&1)==enabled(159,frame))throw new AssertionError("final DMA did not update next register");
        }
        System.out.println("PASS HBlank DMA green swaps apply to the next line across two complete frames");
    }
}
