package com.gba2apk.game;

public final class WindowRasterProbe {
    private static final int IO=0x04000000,VRAM=0x06000000,RAM=0x02000600,PAL=0x05000000;
    private static final int FRONT=0x29cf,BACK=0x7c0c;
    private static int left(int n,int y,int f){return n==0?(35+3*y+13*f)%231:(193+5*y+47*f)%239;}
    private static int right(int n,int y,int f){return n==0?(71+7*y+19*f)%241:(41+2*y+11*f)%237;}
    private static int bounds(int y,int f){
        return (left(0,y,f)<<8)|right(0,y,f)|(left(1,y,f)<<24)|(right(1,y,f)<<16);
    }
    private static boolean inside(int x,int index,int y,int f){
        int from=left(index,y,f),to=right(index,y,f);
        return from<=to?(x>=from&&x<to):(x>=from||x<to);
    }
    public static void main(String[] args){
        Game g=new Game(new byte[0]);
        g.wh(IO,0x6403); // Bitmap BG2 plus two rectangular windows.
        g.wh(IO+0x20,256);g.wh(IO+0x26,256);
        g.wh(IO+0x44,0x078d); // WIN0: y=7..140.
        g.wh(IO+0x46,0x169c); // WIN1: y=22..155.
        g.wh(IO+0x48,0x0400); // WIN0 masks BG2; WIN1 displays BG2.
        g.wh(IO+0x4a,0);     // Outside masks BG2.
        g.wh(PAL,BACK);
        for(int n=0;n<240*160;n++)g.wh(VRAM+2*n,FRONT);
        for(int f=0;f<2;f++){
            g.wh(IO+0xba,0);g.ww(IO+0x40,bounds(0,f));
            for(int y=1;y<=160;y++)g.ww(RAM+4*(y-1),bounds(y,f));
            g.ww(IO+0xb0,RAM);g.ww(IO+0xb4,IO+0x40);g.ww(IO+0xb8,0xa6400001);
            g.stepFrame(700000);
            int[] pixels=g.pixels();
            for(int y=0;y<160;y++)for(int x=0;x<240;x++){
                boolean blocked=y>=7&&y<141&&inside(x,0,y,f);
                boolean exposed=y>=22&&y<156&&inside(x,1,y,f);
                int px=pixels[y*240+x],value=(px>>>19&31)|((px>>>11&31)<<5)|((px>>>3&31)<<10);
                if(value!=(!blocked&&exposed?FRONT:BACK))
                    throw new AssertionError("window composition frame "+f+" at "+x+","+y);
            }
        }
        System.out.println("PASS both horizontal windows respect HBlank, wrap and WIN0 priority over WIN1");
    }
}
