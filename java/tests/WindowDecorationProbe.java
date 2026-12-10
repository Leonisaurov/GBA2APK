package com.gba2apk.game;
public final class WindowDecorationProbe {
    public static void main(String[] args){
        Game g=new Game(new byte[0]);int base=Integer.parseInt(args[0]);
        g.stepLogicFrame(700000);
        if(!Program.NO_CARTRIDGE||g.R[7]!=0x76||g.rw(0x02002400)!=Integer.parseInt(args[1]))
            throw new AssertionError("decorator call and actual layer");
        for(int i=0;i<5;i++)if(NativeWindowLayout.decor0(g,base,i)!=Integer.parseInt(args[i+1]))
            throw new AssertionError("different window dimensions");
        try{NativeWindowLayout.decor0(g,base+8,0);throw new AssertionError("unknown geometry");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        System.out.println("PASS standalone window size and draw layer without ROM");
    }
}
