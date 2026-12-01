package com.gba2apk.game;

import java.util.Arrays;

/** Representative instruction effects across all 16 ARM condition and NZCV combinations. */
public final class ArmPredicationVectors {
    // Truth table with NZCV as the bit index (ARM DDI 0029G).
    private static final int[] EXECUTE = {
        0xf0f0, 0x0f0f, 0xcccc, 0x3333, 0xff00, 0x00ff, 0xaaaa, 0x5555,
        0x0c0c, 0xf3f3, 0xaa55, 0x55aa, 0x0a05, 0xf5fa, 0xffff, 0x0000
    };
    private static final int RAM=0x03004f00, FIRST=0x837e0524, SECOND=0x5997a4fe;

    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("requires translated code without ROM");
        Game g=new Game(new byte[0]);
        final int[] r=new int[16],expected=new int[16];
        int count=0,executed=0;
        for(int family=0;family<10;family++)for(int cond=0;cond<16;cond++)for(int flags=0;flags<16;flags++){
            final int key=0x08000400+8*(16*family+cond),initialPsr=flags<<28|0x1f;
            int psr=initialPsr,m0=FIRST,m1=SECOND;
            for(int i=0;i<r.length;i++)r[i]=0x11110000+i;
            r[0]=0x7fffffff;r[1]=1;r[3]=5;r[4]=RAM;r[15]=key;
            System.arraycopy(r,0,g.R,0,r.length);
            System.arraycopy(r,0,expected,0,r.length);
            g.CPSR=initialPsr;g.ww(RAM,FIRST);g.ww(RAM+4,SECOND);
            expected[15]=key+4;
            if((EXECUTE[cond]&(1<<flags))!=0){
                switch(family){
                    case 0:expected[2]=0x80000000;psr=0x9000001f;break;
                    case 1:expected[2]=5;break;
                    case 2:m1=1;break;
                    case 3:expected[2]=FIRST;expected[4]=RAM+4;break;
                    case 4:expected[2]=-125;break;
                    case 5:expected[2]=FIRST;m0=1;break;
                    case 6:m0=r[0];m1=r[1];expected[4]=RAM+8;break;
                    case 7:expected[2]=FIRST;expected[3]=SECOND;expected[4]=RAM+8;break;
                    case 8:expected[2]=initialPsr;break;
                    case 9:psr=0x7000001f;break;
                    default:throw new AssertionError();
                }
                executed++;
            }
            if(Program.run(g,key)==0||!Arrays.equals(expected,g.R)||g.CPSR!=psr||g.rw(RAM)!=m0||g.rw(RAM+4)!=m1)
                throw new AssertionError(String.format("family %d condition %x flags %x: expected PSR %08x and regs %s, got %08x and %s; RAM %08x %08x",
                    family,cond,flags,psr,Arrays.toString(expected),g.CPSR,Arrays.toString(g.R),g.rw(RAM),g.rw(RAM+4)));
            count++;
        }
        System.out.printf("PASS %d ARM predication states: %d exercised effects and %d skipped without mutation%n",
            count,executed,count-executed);
    }
}
