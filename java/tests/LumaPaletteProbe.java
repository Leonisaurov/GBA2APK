package com.gba2apk.game;
public final class LumaPaletteProbe {
    public static void main(String[] args){
        int base=Integer.parseInt(args[0]),palette=0x02002100;
        Game g=new Game(new byte[0]);g.R[0]=palette;g.R[1]=35;
        int[] levels={0,5,11,16,21,27,31};
        for(int i=0;i<32;i++)g.wh(palette+2*i,i*0x421);
        g.wh(palette+64,31);g.wh(palette+66,31<<5);g.wh(palette+68,31<<10);g.wh(palette+70,0x4d2);
        g.stepLogicFrame(700000);
        for(int i=0;i<32;i++)if(g.rh(palette+2*i)!=levels[i/5]*0x421)
            throw new AssertionError("grayscale index "+i);
        if(g.rh(palette+64)!=5*0x421||g.rh(palette+66)!=16*0x421||g.rh(palette+68)!=0||
            g.rh(palette+70)!=0x4d2||g.R[7]!=0x7a)throw new AssertionError("color coefficients or length");
        g.wb(palette+100,242);
        if(g.quantizedLuma(palette+100,base)!=242)throw new AssertionError("RAM fallback");
        try{g.quantizedLuma(base+32,base);throw new AssertionError("out of range");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        System.out.println("PASS translated grayscale effect, 32 levels and bounded reads");
    }
}
