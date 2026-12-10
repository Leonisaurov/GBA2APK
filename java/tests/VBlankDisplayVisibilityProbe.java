package com.gba2apk.game;

/** Guest VCOUNT anchor fixes which visible field the translated frame represents. */
public final class VBlankDisplayVisibilityProbe {
    private static final int DISPCNT=0x04000000, VCOUNT=0x04000006;
    private static final int RED=0xffff0000, GREEN=0xff00ff00;
    private static void demand(boolean ok,String problem){
        if(!ok)throw new AssertionError(problem);
    }
    private static int count(int[] pixels,int value){
        int n=0; for(int pixel:pixels)if(pixel==value)n++; return n;
    }
    private static void dmaAndHeadless(){
        Game g=new Game(new byte[0]);
        g.stepFrame(700000);
        g.wh(0x02000000,0x7c00); // one blue backdrop halfword
        g.ww(0x040000b0,0x02000000); // DMA0 from EWRAM
        g.ww(0x040000b4,0x05000000); // to palette entry 0
        g.wh(0x040000b8,1);
        g.wh(0x040000ba,0x9000); // enabled, on VBlank, no repeat
        g.wh(0x04000004,8); // VBlank IRQ request
        g.stepFrame(700000);
        demand(g.rh(0x05000000)==0x7c00,"VBlank DMA completed");
        demand((g.rh(0x04000202)&1)!=0,"VBlank interrupt requested");
        demand(count(g.pixels(),RED)==g.pixels().length,"VBlank DMA recolored completed field");
        int[] observed={0};
        g.blockObserver=pc->{
            if(g.rh(VCOUNT)>=160&&observed[0]!=g.frames()){
                int[] visible=g.pixels();
                demand(visible[0]==RED&&visible[visible.length-1]==RED,
                    "published pixels changed before the frame wrapped");
                observed[0]=g.frames();
            }
        };
        g.stepLogicFrame(700000); // the green field must not be published
        demand(g.frames()==3&&observed[0]==2&&count(g.pixels(),RED)==g.pixels().length,
            "logic-only frame must advance clock without publishing a frame");
        g.stepFrame(700000);
        demand(g.frames()==4&&observed[0]==3&&count(g.pixels(),GREEN)==g.pixels().length,
            "capture must publish the next completed visible field at wrap");
        System.out.println("PASS VBlank DMA/IRQ ordering, previous-frame capture and logic-only clock");
    }
    public static void main(String[] args){
        demand(Program.NO_CARTRIDGE,"guest must be detached");
        Game g=new Game(new byte[0]);
        int[] write={-1,-1};boolean[] enabledInDrawing={false};
        g.blockObserver=pc->{
            int line=g.rh(VCOUNT);
            if((g.rh(DISPCNT)&0x0100)!=0){
                if(write[0]<0){write[0]=g.frames();write[1]=line;}
                if(g.frames()==1&&line<160)enabledInDrawing[0]=true;
            }
        };
        g.stepFrame(700000);
        demand(g.rh(DISPCNT)==0&&count(g.pixels(),RED)==g.pixels().length,"stable red before VBlank transition");
        g.stepFrame(700000);int[] early=g.pixels();
        g.stepFrame(700000);
        demand(write[0]==1&&write[1]==160&&!enabledInDrawing[0],"expected guest write in VBlank after all visible lines");
        demand(count(g.pixels(),GREEN)==g.pixels().length,"stable green after transition");
        System.out.printf("Guest enabled BG0 at VCOUNT %d of the second field; prior frame red, next field green.%n",write[1]);
        demand(count(early,RED)==early.length,
            "VBlank retroactively recolored already drawn lines: "+count(early,GREEN)+" green pixels");
        System.out.println("PASS enabled background only affects the following visible field");
        dmaAndHeadless();
    }
}
