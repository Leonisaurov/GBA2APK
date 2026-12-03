package com.gba2apk.game;
public final class ObjPixelDimensionsProbe {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("must be detached");
        final int base=Integer.parseInt(args[0]);
        final int[][] w={{8,16,32,64},{16,32,32,64},{8,8,16,32}},
            h={{8,16,32,64},{8,8,16,32},{16,32,32,64}};
        final Game g=new Game(new byte[0]);
        for(int shape=0;shape<3;shape++)for(int size=0;size<4;size++)for(int lane=0;lane<2;lane++){
            final int address=base+8*(4*shape+size)+4*lane,expect=(lane==0?w:h)[shape][size];
            final int[] hits={0};
            g.wordObserver=(read,a,v)->{
                if(!read||a!=address||v!=expect)throw new AssertionError("invalid word effect");
                hits[0]++;
            };
            if(g.objPixelDimension(address,base,lane)!=expect||hits[0]!=1)
                throw new AssertionError("wrong dimension");
        }
        g.wordObserver=null;
        for(int[] miss:new int[][]{{base+96,0},{base+100,1},{base+4,0},{base,1},{base+1,0}}){
            try{g.objPixelDimension(miss[0],base,miss[1]);throw new AssertionError("unowned read");}
            catch(IllegalStateException e){if(!e.getMessage().contains("lectura de cartucho no traducida"))throw e;}
        }
        g.ww(0x02000100,0x11223344);
        if(g.objPixelDimension(0x02000100,base,0)!=0x11223344)throw new AssertionError("lost bus fallback");
        System.out.println("PASS all 24 dimensions, word observations, reserved shape and live fallback");
    }
}
