package com.gba2apk.game;

import java.nio.file.Files;
import java.nio.file.Paths;

public final class VramSelectedPagesProbe {
    public static void main(String[] args) throws Exception {
        final int stop=Integer.parseInt(args[1]),dst=Integer.parseInt(args[2]),src=Integer.parseInt(args[3]),
            n=Integer.parseInt(args[4]),marker=Integer.parseInt(args[5]);
        final int nextDst=Integer.parseInt(args[8]),offset=Integer.parseInt(args[9]),
            slot=Integer.parseInt(args[10]),consumer=Integer.parseInt(args[11]);
        final String variant=args.length>12?args[12]:"positive";
        Game g=new Game(Program.NO_CARTRIDGE?new byte[0]:Files.readAllBytes(Paths.get(args[0])));
        g.wh(dst-2,0x91ac);g.wh(dst+n,0xf3c4);g.wh(nextDst-2,0x731c);g.wh(nextDst+32,0xe135);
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
            if(g.R[15]==consumer){
                if(g.rw(slot)!=src+offset)throw new AssertionError("original pointer was not published");
                if(variant.equals("rewritten"))g.ww(slot,src+offset+4);
                if(variant.equals("route")){g.ww(slot+4,src+offset);g.R[10]=slot+4;}
            }
            try {
                if(Program.run(g,key)==0)throw new AssertionError("missing block "+Integer.toHexString(key));
            } catch(IllegalStateException e) {
                if(!variant.equals("positive")&&e.getMessage().contains("cartucho no traducida")
                    &&g.rw(nextDst)==0&&g.rh(nextDst-2)==0x731c&&g.rh(nextDst+32)==0xe135)return;
                throw e;
            }
        }
        if(!variant.equals("positive"))throw new AssertionError("unguarded publication accepted");
        if(g.R[15]!=stop||g.rh(dst-2)!=0x91ac||g.rh(dst+n)!=0xf3c4||g.rh(nextDst-2)!=0x731c||g.rh(nextDst+32)!=0xe135)
            throw new AssertionError("copy returned incorrectly or exceeded its extent");
        for(int i=0;i<n;i++)
            if(g.rb(dst+i)!=((marker+13*i)&255))throw new AssertionError("wrong selected asset byte "+i);
        for(int i=0;i<32;i++)
            if(g.rb(nextDst+i)!=((marker+13*(offset+i))&255))throw new AssertionError("wrong published asset byte "+i);
        if(Program.NO_CARTRIDGE){
            try{g.rw(src);throw new AssertionError("global untyped source access");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        }
        System.out.printf("pc=%x r0=%x r1=%x r2=%x flags=%x%n",g.R[15],g.R[0],g.R[1],g.R[2],g.CPSR);
    }
}
