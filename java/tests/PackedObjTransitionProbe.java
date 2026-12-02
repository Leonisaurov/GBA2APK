package com.gba2apk.game;

public final class PackedObjTransitionProbe {
    private static void eq(int a,int b,String label){
        if(a!=b)throw new AssertionError(label+": "+Integer.toHexString(a)+" != "+Integer.toHexString(b));
    }
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected detached code");
        Game g=new Game(new byte[0]);
        g.wh(0x04000000,0x1000);g.ww(0x07000000,0x00100014);g.ww(0x07000004,1);
        g.ww(0x0601001c,0x6a9b0c3d);g.ww(0x06010040,0xa17bf258);
        g.wh(0x05000200,0x1234);g.wh(0x05000204,0x4155);
        g.ww(0x02000ffc,0x22715313);g.ww(0x02001004,0x51365773);
        for(int state:new int[]{0,1,0}){
            int color=state==0?0x7c00:0x03e0,top=20+4*state;
            g.R[0]=state;g.R[15]=Program.ENTRY;g.CPSR=0x1f;
            g.stepFrame(700000);g.render();
            eq(g.rw(0x02001000),color,"palette decoded into EWRAM");
            eq(g.rh(0x05000202),color,"guest palette transfer");
            for(int i=0;i<32;i++)eq(g.rb(0x06010020+i),(i>>>4)==state?0x11:0,"decoded tile");
            int[] pix=g.pixels();
            for(int y=0;y<160;y++)for(int x=0;x<240;x++){
                int rgb=pix[240*y+x],v=(rgb>>>19&31)|((rgb>>>11&31)<<5)|((rgb>>>3&31)<<10);
                eq(v,x>=16&&x<24&&y>=top&&y<top+4?color:0,"pixel "+x+","+y);
            }
            eq(g.rw(0x0601001c),0x6a9b0c3d,"preceding tile");
            eq(g.rw(0x06010040),0xa17bf258,"following tile");
            eq(g.rh(0x05000200),0x1234,"preceding color");
            eq(g.rh(0x05000204),0x4155,"following color");
            eq(g.rw(0x02000ffc),0x22715313,"preceding scratch");
            eq(g.rw(0x02001004),0x51365773,"following scratch");
        }
        System.out.println("PASS normal → rare → normal via translated LZ77/RLE OBJ and palette; 115200 exact pixels, six canaries per frame");
    }
}
