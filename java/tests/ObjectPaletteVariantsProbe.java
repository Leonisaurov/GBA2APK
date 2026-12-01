package com.gba2apk.game;

import java.util.Arrays;

/** Deterministic OBJ palette/geometry oracle. No game assets or random encounter. */
public final class ObjectPaletteVariantsProbe {
    private static final int IO=0x04000000, OAM=0x07000000, PAL=0x05000000;
    private static final int BACK=0x093d, X=53, Y=37, TILE=18;
    // Nintendo AGB Programming Manual, rendering/OBJ character layout.
    private static final int[][] WIDTH={{8,16,32,64},{16,32,32,64},{8,8,16,32}},
        HEIGHT={{8,16,32,64},{8,8,16,32},{16,32,32,64}};
    private static int palette(int slot,int variant){
        return 0x4000|((slot*173+31+variant*257)&0x3fff);
    }
    private static int index(int x,int y,int width,boolean deep){
        return deep?(width*y+x)&255:(x+3*y+5*(x/8)+7*(y/8))&15;
    }
    private static int color(int rgb){
        return (rgb>>>19&31)|((rgb>>>11&31)<<5)|((rgb>>>3&31)<<10);
    }
    private static void fill(Game g,int width,int height,boolean deep,boolean contiguous){
        Arrays.fill(g.vram,0x10000,g.vram.length,(byte)0);
        int tileBytes=deep?64:32,stride=contiguous?width/8:(deep?16:32);
        for(int ty=0;ty<height/8;ty++)for(int tx=0;tx<width/8;tx++){
            int addr=0x10000+32*TILE+tileBytes*(ty*stride+tx);
            for(int y=0;y<8;y++)for(int x=0;x<8;x+=deep?1:2){
                int a=index(tx*8+x,ty*8+y,width,deep);
                if(deep)g.vram[addr+y*8+x]=(byte)a;
                else{
                    int b=index(tx*8+x+1,ty*8+y,width,false);
                    g.vram[addr+y*4+x/2]=(byte)(a|(b<<4));
                }
            }
        }
    }
    private static int verify(Game g,int w,int h,boolean deep,int bank,int flips,int variant){
        g.render();int[] rgb=g.pixels();int transparent=0;
        for(int dy=-1;dy<=h;dy++)for(int dx=-1;dx<=w;dx++){
            int expected=BACK;
            if(dx>=0&&dx<w&&dy>=0&&dy<h){
                int u=(flips&1)==0?dx:w-1-dx,v=(flips&2)==0?dy:h-1-dy;
                int c=index(u,v,w,deep);
                if(c==0)transparent++;
                else expected=palette(deep?c:16*bank+c,variant);
            }
            int actual=color(rgb[(Y+dy)*240+X+dx]);
            if(actual!=expected)throw new AssertionError("OBJ "+w+"x"+h+" deep="+deep+" bank="+bank+
                " flips="+flips+" variant="+variant+" pixel="+dx+","+dy+" got "+actual+" expected "+expected);
        }
        if(transparent==0)throw new AssertionError("the transparent index was not exercised");
        return (w+2)*(h+2);
    }
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached test only");
        Game g=new Game(new byte[0]);g.wh(PAL,BACK);
        for(int i=0;i<128;i++)g.wh(OAM+8*i,0x0200);
        for(int i=0;i<256;i++)g.wh(PAL+512+2*i,palette(i,0));
        int cases=0,pixels=0;
        for(int shape=0;shape<3;shape++)for(int size=0;size<4;size++){
            int w=WIDTH[shape][size],h=HEIGHT[shape][size];
            for(boolean deep:new boolean[]{false,true})for(boolean contiguous:new boolean[]{false,true}){
                fill(g,w,h,deep,contiguous);
                g.wh(IO,0x1000|(contiguous?64:0));
                g.wh(OAM,Y|shape<<14|(deep?0x2000:0));
                for(int flips=0;flips<4;flips++)for(int bank=0;bank<16;bank++){
                    g.wh(OAM+2,X|size<<14|flips<<12);
                    // The low tile bit is ignored at 8 bpp, and the bank
                    // selection is unused. Vary both, not just bank zero.
                    g.wh(OAM+4,TILE|bank<<12|(deep?bank&1:0));
                    pixels+=verify(g,w,h,deep,bank,flips,0);
                    cases++;
                }
            }
        }
        // Same tile graphics, alternative palette applied on a deterministic
        // frame. Require the new colors and the same transparency mask.
        final int bank=11;
        g.wh(OAM,Y);g.wh(OAM+2,X);g.wh(OAM+4,TILE|bank<<12);
        g.wh(IO,0x1040);fill(g,8,8,false,true);
        for(int v=1;v<=31;v++){
            for(int i=0;i<16;i++)g.wh(PAL+512+2*(bank*16+i),palette(bank*16+i,v));
            pixels+=verify(g,8,8,false,bank,0,v);cases++;
        }
        System.out.println("PASS "+cases+" forced OBJ cases: "+pixels+" exact pixels, all palette banks, geometry, mapping, flips and palette swaps");
    }
}
