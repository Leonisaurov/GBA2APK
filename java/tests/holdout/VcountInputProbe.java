package com.gba2apk.game;
final class VcountInputProbe {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("wrong compiled contract");
        Game g=new Game(new byte[0]);
        int start=Integer.parseInt(args[0]),finished=Integer.parseInt(args[1],16);
        for(int f=1;f<=start+4;f++){g.keys(f==start?8:0);g.stepLogicFrame(700000);}
        if(g.pc()!=finished||(g.CPSR&Game.CPSR_T)!=0||g.rw(0x02000914)!=0x7c592ab1)
            throw new AssertionError("missing completion or wrong terminal state");
        for(int i=0;i<6;i++)
            System.out.printf(java.util.Locale.ROOT,"%s%08x",i==0?"":" ",g.rw(0x02000900+4*i));
        System.out.println();
    }
}
