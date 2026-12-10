package com.gba2apk.game;
public final class DirectPaletteBankProbe {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected detached program");
        int dst=Integer.parseInt(args[0]),variant=Integer.parseInt(args[1]),pc=Integer.parseInt(args[2]);
        Game g=new Game(new byte[0]);
        for(int i=-1;i<17;i++)g.wh(dst+2*i,0x4abc);
        g.stepFrame(700000);
        if(g.R[15]!=pc||g.R[7]!=0x67||(g.CPSR&32)==0)throw new AssertionError("did not return");
        for(int i=0;i<16;i++)if(g.rh(dst+2*i)!=((0x67+683*i+variant)&0x7fff))
            throw new AssertionError("wrong palette color");
        if(g.rh(dst-2)!=0x4abc||g.rh(dst+32)!=0x4abc)throw new AssertionError("adjacent write");
        System.out.println("PASS verified CpuSet writes exactly one palette bank without ROM");
    }
}
