package com.gba2apk.game;

import java.util.Arrays;

/**
 * ARM7TDMI empty register list edge: both PUSH and POP transfer PC
 * and move SP by sixteen words. Explicit PC/LR or a low-register list
 * still transfers its actual number of registers.
 */
public final class ThumbEmptyStackTransfer {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("requires translated code without ROM");
        Game g=new Game(new byte[0]);
        int[] regs=new int[16],expect=new int[16];
        final int SENTINEL=0xfdac2943;
        int count=0;
        for(int n=0;n<6;n++)for(int phase=0;phase<2;phase++)
        for(int ram:new int[]{0x02004200,0x03004f00})for(int low=0;low<4;low++)
        for(int target:new int[]{0x08000500,0x08000601})for(int flags:new int[]{0,6,9,15}){
            final int pc=0x08000400+n*16+phase*10,sp=ram+low,cpsr=(flags<<28)|0xff;
            for(int i=0;i<15;i++)regs[i]=0xbead1789+0xc0* i;
            regs[13]=sp;regs[15]=pc;
            System.arraycopy(regs,0,g.R,0,regs.length);
            System.arraycopy(regs,0,expect,0,expect.length);
            for(int a=ram-68;a<=ram+4;a+=4)g.ww(a,SENTINEL);
            if(n>=3)g.ww(ram,target);
            g.CPSR=cpsr;
            final boolean pcLoad=n==3||n==4;
            int store=-1,value=0;
            expect[15]=pcLoad?target&~1:pc+4;
            if(!pcLoad)expect[2]=regs[8];
            switch(n){
                case 0:expect[13]=sp-64;store=ram-64;value=pc+6;break;
                case 1:expect[13]=sp-4;store=ram-4;value=regs[14];break;
                case 2:expect[13]=sp-4;store=ram-4;value=regs[0];break;
                case 3:expect[13]=sp+64;break;
                case 4:expect[13]=sp+4;break;
                case 5:expect[13]=sp+4;expect[0]=target;break;
                default:throw new AssertionError();
            }
            if(Program.run(g,pc|1)==0||!Arrays.equals(expect,g.R)||g.CPSR!=cpsr)
                throw new AssertionError(String.format("transfer %d PC %08x SP %08x target %08x: wanted %s; got %s, PSR %08x",
                    n,pc,sp,target,Arrays.toString(expect),Arrays.toString(g.R),g.CPSR));
            for(int a=ram-68;a<=ram+4;a+=4){
                int expected=a==store?value:a==ram&&n>=3?target:SENTINEL;
                if(g.rw(a)!=expected)
                    throw new AssertionError(String.format("transfer %d changed word %08x: wanted %08x, got %08x",n,a,expected,g.rw(a)));
            }
            if(pcLoad&&(Program.run(g,(target&~1)|1)==0||g.R[4]!=0x77))
                throw new AssertionError("did not dispatch the translated Thumb target");
            count++;
        }
        System.out.println("PASS "+count+" Thumb stack transfers: empty and singleton lists, SP alignment, flags, memory footprint and PC dispatch");
    }
}
