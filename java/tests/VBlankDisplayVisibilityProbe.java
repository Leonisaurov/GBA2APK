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
    }
}
