package com.gba2apk.game;
public final class Mode3AtlasProbe {
    static final int CELL=0x03000200, COORD=0x08000500, BANK=0x08000600;
    static final int LOOP=0x08000113, BLITTER=0x08000201;
    static int pos(int x,int y){return 0x06000000+2*(240*y+x);}
    static void expect(boolean test,String why){if(!test)throw new AssertionError(why);}
    static Game dispatch(int tile){
        Game g=new Game(new byte[0]);g.CPSR=0x3f;
        g.wh(0x04000000,0x0403);
        g.R[13]=0x03007f00;g.R[5]=CELL;g.R[6]=COORD;
        g.R[7]=20;g.R[8]=BANK;g.R[9]=CELL+16;g.R[4]=0x04000006;
        g.ww(CELL,tile);
        expect(Program.run(g,LOOP)>0&&g.R[15]==(BLITTER&~1),"original loop/call path");
        return g;
    }
    public static void main(String[] args){
        expect(Program.NO_CARTRIDGE,"must be detached");
        for(int tile:new int[]{0,1}){
            Game g=dispatch(tile);g.stepLogicFrame(700000);
            for(int pixel=0;pixel<8;pixel++)
                expect(g.rh(pos(8+pixel%4,8+pixel/4))==0x1000*(tile+1)+pixel,"wrong indexed pixel");
        }
        // OOB and negative indices must not select the next valid
        // image or an address before the bank. A different live type
        // or stride may not borrow the previously selected record.
        for(int tile:new int[]{-1,2,0,1}){
            Game g=dispatch(tile);
            if(tile==0)g.ww(CELL,1);
            if(tile==1)g.R[7]+=4;
            try{g.stepLogicFrame(700000);throw new AssertionError("invalid atlas provenance accepted "+tile);}
            catch(IllegalStateException ex){expect(ex.getMessage().contains("lectura de cartucho no traducida"),"wrong rejection "+ex);}
        }
        expect(!NativeMode3Bitmaps.contains(1,BANK+40,2),"next bitmap is not a member");
        System.out.println("PASS live cell selects disjoint RGB555 members, rejects invalid type/stride/neighbor");
    }
}
