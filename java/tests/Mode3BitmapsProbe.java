package com.gba2apk.game;
public final class Mode3BitmapsProbe {
    private static final int VRAM=0x06000000;
    private static int pos(int x,int y){return VRAM+2*(240*y+x);}
    private static void expect(boolean ok,String message){if(!ok)throw new AssertionError(message);}
    public static void main(String[] args){
        expect(Program.NO_CARTRIDGE,"must be detached");
        Game g=new Game(new byte[0]);
        g.wh(0x04000000,0x0403);
        g.wh(pos(0,2),0x3456);g.wh(pos(4,2),0x3456);g.wh(pos(10,5),0x3456);
        g.stepLogicFrame(400000);
        int[] a={0x7c00,0x001f,0x03e0,0x5c00,0x4567,0x4222};
        int[] b={0x7fff,0x0011,0x0022,0x0033};
        for(int i=0;i<a.length;i++)expect(g.rh(pos(1+i%3,2+i/3))==a[i],"odd-width row "+i);
        for(int i=0;i<b.length;i++){
            expect(g.rh(pos(6+i,5))==b[i],"word pair "+i);
            expect(g.rh(pos(8+i,7))==b[i],"saved alias reuse "+i);
        }
        Game nonzero=new Game(new byte[0]);
        nonzero.ww(0x03000200,1);nonzero.stepLogicFrame(400000);
        expect(nonzero.rh(pos(6,5))==b[0]&&nonzero.rh(pos(8,7))==0,"nonzero exits without second alias draw");
        expect(g.rh(pos(0,2))==0x3456&&g.rh(pos(4,2))==0x3456&&g.rh(pos(10,5))==0x3456,"VRAM neighbor");
        expect(!NativeMode3Bitmaps.contains(0,0x08000410,2),"adjacent image header");
        expect(!NativeMode3Bitmaps.contains(0,0x0800040e,4),"unaligned or cross-end word");
        expect(!NativeMode3Bitmaps.contains(0,0x08000402,2),"height is not a pixel");
        for(int reg:new int[]{0,14}){
            Game bad=new Game(new byte[0]);
            bad.blockObserver=tag->{if(tag==0x08000201)bad.R[reg]+=reg==0?16:2;};
            try{bad.stepLogicFrame(400000);throw new AssertionError("accepted mismatched bitmap owner");}
            catch(IllegalStateException err){expect(err.getMessage().contains("lectura de cartucho no traducida"),"wrong failure: "+err);}
        }
        Game badAlias=new Game(new byte[0]);
        badAlias.blockObserver=tag->{if(tag==0x08000201&&badAlias.R[14]==0x08000117)badAlias.R[7]+=2;};
        try{badAlias.stepLogicFrame(400000);throw new AssertionError("accepted wrong saved alias");}
        catch(IllegalStateException err){expect(err.getMessage().contains("lectura de cartucho no traducida"),"wrong alias failure: "+err);}
        System.out.println("PASS Mode 3 detached guest width/height, odd edges, paired words and neighboring controls");
    }
}
