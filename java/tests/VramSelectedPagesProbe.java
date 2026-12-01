package com.gba2apk.game;

import java.nio.file.Files;
import java.nio.file.Paths;

public final class VramSelectedPagesProbe {
    public static void main(String[] args) throws Exception {
        final int stop=Integer.parseInt(args[1]),dst=Integer.parseInt(args[2]),src=Integer.parseInt(args[3]),
            n=Integer.parseInt(args[4]),marker=Integer.parseInt(args[5]);
        Game g=new Game(Program.NO_CARTRIDGE?new byte[0]:Files.readAllBytes(Paths.get(args[0])));
        g.wh(dst-2,0x91ac);g.wh(dst+n,0xf3c4);
        final int boot=Integer.parseInt(args[6]),producer=Integer.parseInt(args[7]);
        // This fixture isolates the selected-resource proof: complete the
        // real startup DMA, then drive each proven producer individually.
        for(int i=0;i<4000&&g.R[15]!=boot;i++){
            int key=(g.R[15]&~1)|((g.CPSR&Game.CPSR_T)!=0?1:0);
            if(Program.run(g,key)==0)throw new AssertionError("missing startup block");
        }
        if(g.R[15]!=boot||(g.CPSR&Game.CPSR_T)==0)throw new AssertionError("startup did not return to Thumb");
        g.R[15]=producer;
        for(int i=0;i<4000&&g.R[15]!=stop;i++){
            int key=(g.R[15]&~1)|((g.CPSR&Game.CPSR_T)!=0?1:0);
            if(Program.run(g,key)==0)throw new AssertionError("missing block "+Integer.toHexString(key));
        }
        if(g.R[15]!=stop||g.rh(dst-2)!=0x91ac||g.rh(dst+n)!=0xf3c4)
            throw new AssertionError("copy returned incorrectly or exceeded its extent");
        for(int i=0;i<n;i++)
            if(g.rb(dst+i)!=((marker+13*i)&255))throw new AssertionError("wrong selected asset byte "+i);
        if(Program.NO_CARTRIDGE){
            try{g.rw(src);throw new AssertionError("global untyped source access");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        }
        System.out.printf("pc=%x r0=%x r1=%x r2=%x flags=%x%n",g.R[15],g.R[0],g.R[1],g.R[2],g.CPSR);
    }
}
