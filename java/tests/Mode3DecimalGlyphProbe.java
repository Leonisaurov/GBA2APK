package com.gba2apk.game;
public final class Mode3DecimalGlyphProbe {
    static final int BASE=0x08000600,BLITTER=0x08000201,RET=0x08000427,SP=0x03007e00;
    static void check(boolean yes,String why){if(!yes)throw new AssertionError(why);}
    static Game prepare(int digit,int place){
        Game g=new Game(new byte[0]);g.CPSR=0x3f;g.R[13]=SP;g.R[14]=RET;
        g.wh(0x04000000,0x0403);
        g.R[0]=BASE+180*digit;g.R[1]=14;g.R[2]=13;
        g.R[4]=place;g.R[5]=SP+4*place;g.R[8]=BASE;g.R[10]=180;
        g.ww(g.R[5],digit);
        return g;
    }
    static void draw(Game g){
        int tag=BLITTER;
        for(int i=0;i<1000&&tag!=RET;i++){
            check(Program.run(g,tag)>0,"original glyph draw missing");
            tag=g.R[15]|1;
        }
        check(tag==RET,"glyph draw did not return");
    }
    public static void main(String[] args){
        check(Program.NO_CARTRIDGE,"must detach");
        for(int digit:new int[]{0,4,9}){
            Game g=prepare(digit,digit);draw(g);
            for(int i=0;i<88;i++){
                int vram=0x06000000+2*(14+i%8+(13+i/8)*240);
                check(g.rh(vram)==0x100*(digit+1)+i,"wrong glyph pixel");
            }
        }
        for(int fault=0;fault<5;fault++){
            Game g=prepare(fault==0?10:4,4);
            if(fault==1)g.ww(g.R[5],3);
            if(fault==2)g.R[5]+=4;
            if(fault==3)g.R[8]+=180;
            if(fault==4)g.R[14]+=2;
            try{draw(g);throw new AssertionError("unowned glyph "+fault);}
            catch(IllegalStateException ex){check(ex.getMessage().contains("lectura de cartucho no traducida"),"wrong failure "+ex);}
        }
        System.out.println("PASS exact decimal glyphs, wrong digit/slot/base/LR and neighboring bitmap");
    }
}
