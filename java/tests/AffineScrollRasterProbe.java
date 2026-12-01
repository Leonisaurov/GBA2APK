package com.gba2apk.game;

public final class AffineScrollRasterProbe {
    private static final int IO=0x04000000,VRAM=0x06000000,PAL=0x05000000,RAM=0x02002000,BACK=0x1da;
    private static int origin(int y,int frame){return ((31*y+47*frame)%211-44)*256+128;}
    private static int color(int x,int y){return (x*71+1923*y)&32767;}
    public static void main(String[] args){
        Game g=new Game(new byte[0]);g.wh(PAL,BACK);
        // Nonzero PB is deliberately not carried over a repeated X reset;
        // Y must continue to advance independently with its signed PD.
        g.wh(IO,0x403);
        g.wh(IO+0x20,192);g.wh(IO+0x22,-256);
        g.wh(IO+0x24,-32);g.wh(IO+0x26,192);
        for(int y=0;y<160;y++)for(int x=0;x<240;x++)g.wh(VRAM+2*(y*240+x),color(x,y));
        for(int frame=0;frame<2;frame++){
            g.wh(IO+0xba,0);g.ww(IO+0x28,origin(0,frame));g.ww(IO+0x2c,16*256);
            for(int y=1;y<=160;y++)g.ww(RAM+4*(y-1),origin(y/2,frame)|0xf0000000);
            g.ww(IO+0xb0,RAM);g.ww(IO+0xb4,IO+0x28);g.ww(IO+0xb8,0xa6400001);
            g.stepFrame(700000);
            int[] pixels=g.pixels();
            for(int y=0;y<160;y++)for(int x=0;x<240;x++){
                int ix=y==0?origin(0,frame):origin(y/2,frame);
                int u=Math.floorDiv(ix+192*x,256),v=Math.floorDiv(16*256+192*y-32*x,256);
                int expected=u<0||u>=240||v<0||v>=160?BACK:color(u,v),p=pixels[y*240+x];
                int actual=(p>>>19&31)|((p>>>11&31)<<5)|((p>>>3&31)<<10);
                if(actual!=expected)throw new AssertionError("affine frame "+frame+" at "+x+","+y+" sampling "+u+","+v);
            }
        }
        System.out.println("PASS HBlank reference writes reset only X while signed affine Y advances; every pixel matched");
        Game full=oneShot();
        full.stepFrame(700000);checkOneShot(full,0);
        full.stepFrame(700000);checkOneShot(full,1);
        Game logic=oneShot();
        logic.stepLogicFrame(700000);
        logic.stepFrame(700000);checkOneShot(logic,1);
        System.out.println("PASS one HBlank write resets the live origin; next frame reloads it even after logic-only execution");
    }
    private static Game oneShot(){
        Game g=new Game(new byte[0]);g.wh(PAL,31);g.wh(IO,0x403);
        g.wh(IO+0x20,256);g.wh(IO+0x22,256);g.wh(IO+0x24,0);g.wh(IO+0x26,0);
        for(int x=0;x<240;x++)g.wh(VRAM+2*x,0x4000+x);
        g.wh(RAM,0x500);g.ww(IO+0xb0,RAM);g.ww(IO+0xb4,IO+0x28);g.ww(IO+0xb8,0xa0400001);
        return g;
    }
    private static void checkOneShot(Game g,int frame){
        int[] pixels=g.pixels();
        int digest=0x811c9dc5;
        for(int y=0;y<160;y++)for(int x=0;x<240;x++){
            int u=x+(frame==0?(y==0?0:y+4):y+5);
            int p=pixels[y*240+x],actual=(p>>>19&31)|((p>>>11&31)<<5)|((p>>>3&31)<<10);
            if(actual!=(u>=240?31:0x4000+u))throw new AssertionError("one-shot reference at "+x+","+y+" frame "+frame+" actual "+Integer.toHexString(actual)+" ref "+Integer.toHexString(g.rw(IO+0x28)));
            digest=(digest^(actual&255))*0x01000193;
            digest=(digest^(actual>>>8))*0x01000193;
        }
        if(digest!=(frame==0?0xdb4c7fb5:0x2a5bd585))throw new AssertionError("unmatched reference digest");
    }
}
