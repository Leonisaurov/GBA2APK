package com.gba2apk.game;

public final class TextScrollRasterProbe {
    private static final int IO=0x04000000,VRAM=0x06000000,PAL=0x05000000,RAM=0x02000200;
    private static int shiftX(int y,int frame){return (385+17*y+81*frame)&511;}
    private static int shiftY(int y,int frame){return (252+13*y+37*frame)&511;}
    private static int tilePixel(int x,int y){return ((x*19+y*7+(x>>>3)*13+(y>>>3)*11)&63)+1;}
    private static int color(int i){return i*237&32767;}
    public static void main(String[] args){
        for(int bg:new int[]{0,3}){
            Game g=new Game(new byte[0]);
            g.wh(IO,0x100<<bg);
            // 512x256 8bpp tile map, 8x8 tiles with distinct repeat periods.
            g.wh(IO+8+2*bg,0x5080);
            for(int i=1;i<=64;i++)g.wh(PAL+2*i,color(i));
            for(int i=0;i<64;i++){
                for(int y=0;y<8;y++)for(int x=0;x<8;x+=2){
                    int tx=(i&7)*8+x,ty=(i>>>3)*8+y;
                    g.wh(VRAM+i*64+y*8+x,tilePixel(tx,ty)|(tilePixel(tx+1,ty)<<8));
                }
            }
            for(int i=0;i<32*64;i++){
                int page=i>>>10,x=(i&31)+page*32,y=(i>>>5)&31;
                g.wh(VRAM+0x8000+2*i,((y&7)<<3)|(x&7));
            }
            for(int frame=0;frame<2;frame++){
                g.wh(IO+0xba,0);
                g.ww(IO+16+4*bg,shiftX(0,frame)|(shiftY(0,frame)<<16));
                for(int y=1;y<161;y++)
                    g.ww(RAM+4*(y-1),(0xf000|shiftX(y,frame))|((0x8a00|shiftY(y,frame))<<16));
                g.ww(IO+0xb0,RAM);
                g.ww(IO+0xb4,IO+16+4*bg);
                g.ww(IO+0xb8,0xa6400001); // DMA0, HBlank, repeat, fixed destination, one word.
                g.stepFrame(700000);
                int[] pixels=g.pixels();
                for(int y=0;y<160;y++)for(int x=0;x<240;x++){
                    int u=(x+shiftX(y,frame))&511,v=(y+shiftY(y,frame))&255;
                    int p=pixels[y*240+x],actual=(p>>>19&31)|((p>>>11&31)<<5)|((p>>>3&31)<<10);
                    if(actual!=color(tilePixel(u&63,v&63)))
                        throw new AssertionError("BG"+bg+" frame "+frame+" sample "+x+","+y+" mapped to "+u+","+v);
                }
            }
        }
        System.out.println("PASS HBlank DMA scrolls two tiled backgrounds by independent coordinates on all lines");
    }
}
