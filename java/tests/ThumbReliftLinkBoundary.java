package com.gba2apk.game;

import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.Arrays;

/** ARM7TDMI link halves can execute individually even when a ROM suffix follows. */
public final class ThumbReliftLinkBoundary {
    public static void main(String[] args)throws Exception{
        byte[] input=Files.readAllBytes(Paths.get(args[0]));
        Game g=new Game(input);
        int[] baseline=new int[16],expected=new int[16];
        int tested=0;
        for(int n=0;n<8;n++)for(int flags=0;flags<16;flags++){
            for(int i=0;i<baseline.length;i++)baseline[i]=0x10239874+i*0x12345;
            int addr=0x03003580+0x20*n;
            baseline[15]=addr;
            System.arraycopy(baseline,0,expected,0,baseline.length);
            System.arraycopy(baseline,0,g.R,0,baseline.length);
            int psr=flags<<28|0xff;
            g.CPSR=psr;
            int spent=Program.run(g,addr|1);
            switch(n){
                case 0:case 2:expected[14]=addr+4+4096;expected[15]=addr+2;break;
                case 1:case 3:expected[14]=addr+4-4096;expected[15]=addr+2;break;
                case 4:expected[14]=(addr+4)|1;expected[15]=addr+8;break;
                case 5:expected[14]=(addr+4)|1;expected[15]=addr+4-4096+2*1023;break;
                case 7:expected[14]=addr+4;expected[15]=addr+2;break;
                case 6:
                    if(spent!=0)throw new AssertionError("an incomplete halfword became executable");
                    break;
                default:throw new AssertionError();
            }
            if((n!=6&&spent==0)||!Arrays.equals(expected,g.R)||g.CPSR!=psr)
                throw new AssertionError(String.format("case %d at %08x: LR %08x instead of %08x; PC %08x instead of %08x; spent %d",
                    n,addr,g.R[14],expected[14],g.R[15],expected[15],spent));
            if(n<4&&Program.run(g,(addr+2)|1)!=0)
                throw new AssertionError("uncopied suffix became executable");
            if(n==7){
                expected[14]=(addr+4)|1;expected[15]=addr+6;
                if(Program.run(g,(addr+2)|1)==0||!Arrays.equals(expected,g.R)||g.CPSR!=psr)
                    throw new AssertionError("separately mapped BL halves did not join at the dispatch boundary");
            }
            tested++;
        }
        System.out.println("PASS "+tested+" relocated Thumb link states: split, fused, negative offsets and incomplete halfword rejection");
    }
}
