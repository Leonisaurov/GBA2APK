package com.gba2apk.game;

public final class ObjectHorizontalMosaicProbe {
    private static final int IO=0x04000000,OAM=0x07000000,PAL=0x05000000,VRAM=0x06010000;
    private static final int BACK=0x49a6;
    private static int color(int index){return index==0?BACK:index*239&32767;}
    private static Game scene(){
        Game g=new Game(new byte[0]);g.wh(IO,0x1000);g.wh(PAL,BACK);
        for(int n=1;n<16;n++)g.wh(PAL+512+2*n,color(n));
        g.wh(IO+0x4c,0x0300);
        for(int i=0;i<128;i++)g.wh(OAM+8*i,0x0200);
        return g;
    }
    private static void sprite(Game g,int n,int x,int y,int priority,boolean mosaic,int row){
        g.wh(OAM+n*8,y|(mosaic?0x1000:0));g.wh(OAM+n*8+2,x&511);g.wh(OAM+n*8+4,n|priority<<10);
        for(int i=0;i<8;i++)g.ww(VRAM+n*32+4*i,row);
    }
    private static void expect(Game g,int y,int... indices){
        g.render();expectPixels(g.pixels(),y,indices);
    }
    private static void expectPixels(int[] p,int y,int... indices){
        for(int x=0;x<indices.length;x++){
            int a=p[y*240+x],v=(a>>>19&31)|((a>>>11&31)<<5)|((a>>>3&31)<<10);
            if(v!=color(indices[x]))throw new AssertionError("OBJ mosaic x="+x+" actual "+v+" != "+color(indices[x]));
        }
    }
    public static void main(String[] args){
        Game g=scene();sprite(g,0,1,8,2,true,0x87654321);
        expect(g,8,0,1,1,1,4,4,4,4,8,0);
        g.wh(IO,0x3000);g.wh(IO+0x40,0x0102);g.wh(IO+0x44,0x0810);g.wh(IO+0x4a,0x10);
        expect(g,8,0,0,1,1,4,4,4,4,8,0);
        g=scene();sprite(g,0,1,8,2,true,0x87654321);sprite(g,1,3,8,0,true,9);
        expect(g,8,0,1,1,9,4,4,4,4,8,8,8,0);
        g=scene();sprite(g,0,0,8,2,true,0x00000301);sprite(g,1,1,8,0,true,0);
        expect(g,8,1,0,0);
        g=scene();sprite(g,0,1,8,2,true,0x87654321);sprite(g,1,6,8,0,false,9);
        expect(g,8,0,1,1,1,4,4,9,7);
        g=scene();sprite(g,0,1,0,2,true,0x87654321);
        int array=0x02002800;g.wh(IO+0x4c,0);
        for(int y=1;y<=160;y++)g.wh(array+2*(y-1),(y&1)==1?0x0300:0);
        g.ww(IO+0xb0,array);g.ww(IO+0xb4,IO+0x4c);g.ww(IO+0xb8,0xa2400001);
        g.stepFrame(700000);
        int[] lines=g.pixels();
        for(int y=0;y<8;y++){
            if((y&1)==0)expectPixels(lines,y,0,1,2,3,4,5,6,7,8,0);
            else expectPixels(lines,y,0,1,1,1,4,4,4,4,8,0);
        }
        System.out.println("PASS OBJ horizontal mosaic screen phase, priority, transparent metadata, post-latch windows and HBlank width");
    }
}
