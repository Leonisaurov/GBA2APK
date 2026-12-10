package com.gba2apk.game;

import java.util.Arrays;

/**
 * ARM DDI 0029G, Thumb formats 12 and 13. Execution rules independently
 * corroborated by mGBA src/arm/isa-thumb.c (ADD5, ADD6, ADD7 and SUB4).
 */
public final class ThumbSpArithmeticVectors {
    private static final int[] SPS = {
        0x03007f00, 0x03007f01, 0x03007f02, 0x03007f03, 0, 1,
        0x7fffffff, 0x80000000, 0xfffffffe, 0xffffffff
    };
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("requires translated code without ROM");
        Game g=new Game(new byte[0]);
        int[] initial=new int[16],expected=new int[16];
        for(int r=0;r<15;r++)initial[r]=0xd7e85193+r*0x01020304;
        int tests=0;
        for(int n=0;n<4352;n++){
            int pc=0x08000400+8*n+2*(n&1),key=pc|1;
            for(int sp:SPS)for(int flags=0;flags<16;flags++){
                initial[13]=sp;initial[15]=pc;
                int cpsr=(flags<<28)|0xff;
                g.CPSR=cpsr;
                System.arraycopy(initial,0,g.R,0,g.R.length);
                System.arraycopy(initial,0,expected,0,expected.length);
                expected[15]=pc+2; // fixture ends in a self branch
                if(n<2048){
                    int rd=n/256,offset=n%256*4;
                    expected[rd]=((pc+4)/4)*4+offset;
                }else if(n<4096){
                    int rd=(n-2048)/256,offset=n%256*4;
                    expected[rd]=sp+offset;
                }else{
                    int offset=n%128*4;
                    expected[13]=n<4224?sp+offset:sp-offset;
                }
                if(Program.run(g,key)==0||g.CPSR!=cpsr||!Arrays.equals(g.R,expected))
                    throw new AssertionError(String.format("case %d, key %08x, SP %08x, PSR %08x: expected %s, actual %s; actual PSR %08x",
                        n,key,sp,cpsr,Arrays.toString(expected),Arrays.toString(g.R),g.CPSR));
                tests++;
            }
        }
        System.out.println("PASS "+tests+" translated Thumb PC/SP arithmetic cases; flags and other registers unchanged");
    }
}
