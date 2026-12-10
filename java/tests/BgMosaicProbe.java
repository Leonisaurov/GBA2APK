package com.gba2apk.game;

public final class BgMosaicProbe {
    private static final int IO=0x04000000,VRAM=0x06000000,PAL=0x05000000,BACK=0x127;
    private static int entry(int x,int y){return (x*7+y*13)&63;}
    private static int color(int index){return index==0?BACK:index*301&32767;}
    private static int direct(int x,int y){return (x*231+y*153)&32767;}
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError();
        Game g=new Game(new byte[0]);
        g.wh(PAL,BACK);
        for(int i=1;i<64;i++)g.wh(PAL+2*i,color(i));
        for(int y=0;y<8;y++)for(int x=0;x<8;x+=2)
            g.wh(VRAM+y*8+x,entry(x,y)|(entry(x+1,y)<<8));
        // Mode 0, 8bpp tile zero, scroll not on a mosaic boundary.
        g.wh(IO,0x100);g.wh(IO+0x10,5);g.wh(IO+0x12,7);
        // Mode 2, 128x128 map at the same base, scroll wraps.
        g.wh(IO+0x20,256);g.wh(IO+0x22,0);g.wh(IO+0x24,0);g.wh(IO+0x26,256);
        g.ww(IO+0x28,-3*256);g.ww(IO+0x2c,2*256);
        for(int mode:new int[]{0,2,5}){
            boolean bitmap=mode==5,affine=mode!=0;
            if(bitmap)for(int y=0;y<128;y++)for(int x=0;x<160;x++)
                g.wh(VRAM+2*(y*160+x),direct(x,y));
            g.wh(IO,affine?0x400|mode:0x100);
            int cfg=bitmap?0:affine?0x2800:0x0880;
            for(int variant=0;variant<4;variant++){
                int h=variant==1?3:variant==2?16:1,v=variant==1?5:variant==2?7:1;
                // Variant 0: disabled despite nonzero register. Variant 3:
                // bit enabled, sizes zero encoded, so no sampling change.
                g.wh(IO+0x4c,variant==0?0x3765:((v-1)<<4)|(h-1)|0x3700);
                g.wh(IO+(affine?12:8),cfg|(variant==0?0:64));
                g.render();
                int[] pixels=g.pixels();
                for(int y=0;y<160;y++)for(int x=0;x<240;x++){
                    int u=(x/h)*h+(affine?-3:5),w=(y/v)*v+(affine?2:7);
                    int expected=bitmap?(u>=0&&u<160&&w<128?direct(u,w):BACK):color(entry(u&7,w&7));
                    int argb=pixels[y*240+x],actual=(argb>>>19&31)|((argb>>>11&31)<<5)|((argb>>>3&31)<<10);
                    if(actual!=expected)
                        throw new AssertionError("mode "+mode+" at "+x+","+y+" sampling "+u+","+w+": "+actual+" not "+expected);
                }
            }
            System.out.println("PASS BG mosaic mode "+mode+" checks four layouts pixel by pixel, including disabled and 1:1");
        }
    }
}
