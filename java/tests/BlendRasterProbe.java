package com.gba2apk.game;

public final class BlendRasterProbe {
    private static final int IO=0x04000000,VRAM=0x06000000,PAL=0x05000000,RAM=0x02000800;
    private static final int BACK=0x7d3f;
    private static int color(int x,int y){return (x*31+239*y)&32767;}
    private static int style(int y,int f){return (y+f)&3;}
    private static int alphaA(int y,int f){return (y*3+f*7)&31;}
    private static int alphaB(int y,int f){return (31-y*5+f*3)&31;}
    private static int intensity(int y,int f){return (13*y+f*11)&31;}
    private static int blend(int y,int f){
        int flags=style(y,f)==1?0x2004:((y&4)==0?4:32);
        return flags|(style(y,f)<<6)|(alphaA(y,f)<<16)|(alphaB(y,f)<<24);
    }
    private static int expected(int x,int y,int f){
        int old=color(x,y),result=0,mode=style(y,f),v=Math.min(16,intensity(y,f));
        if(mode==0||mode>=2&&(y&4)!=0)return old;
        for(int shift=0;shift<15;shift+=5){
            int a=old>>>shift&31,b=BACK>>>shift&31;
            int c=mode==1?Math.min(31,(a*Math.min(16,alphaA(y,f))+b*Math.min(16,alphaB(y,f)))/16)
                :mode==2?a+(31-a)*v/16:a-a*v/16;
            result|=c<<shift;
        }
        return result;
    }
    public static void main(String[] args){
        Game g=new Game(new byte[0]);g.wh(IO,0x403);
        g.wh(IO+0x20,256);g.wh(IO+0x26,256);g.wh(PAL,BACK);
        for(int y=0;y<160;y++)for(int x=0;x<240;x++)g.wh(VRAM+2*(y*240+x),color(x,y));
        for(int f=0;f<2;f++){
            g.wh(IO+0xba,0);g.wh(IO+0xc6,0);
            g.ww(IO+0x50,blend(0,f));g.wh(IO+0x54,intensity(0,f));
            for(int y=1;y<=160;y++){
                g.ww(RAM+4*(y-1),blend(y,f));g.wh(RAM+0x400+2*(y-1),intensity(y,f));
            }
            g.ww(IO+0xb0,RAM);g.ww(IO+0xb4,IO+0x50);g.ww(IO+0xb8,0xa6400001);
            g.ww(IO+0xbc,RAM+0x400);g.ww(IO+0xc0,IO+0x54);g.ww(IO+0xc4,0xa2400001);
            g.stepFrame(700000);
            int[] pixels=g.pixels();
            for(int y=0;y<160;y++)for(int x=0;x<240;x++){
                int p=pixels[y*240+x],val=(p>>>19&31)|((p>>>11&31)<<5)|((p>>>3&31)<<10);
                if(val!=expected(x,y,f))throw new AssertionError("color effect frame "+f+" at "+x+","+y);
            }
        }
        System.out.println("PASS per-line alpha, brighten and darken use separate HBlank DMA values and layer masks");
    }
}
