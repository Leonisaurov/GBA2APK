package com.gba2apk.game;

public final class ArmPcImmediateProbe {
    static void result(Game g,int marker,boolean thumb){
        g.stepFrame(700000);
        if(!Program.NO_CARTRIDGE||g.R[7]!=marker||((g.CPSR&0x20)!=0)!=thumb)
            throw new AssertionError("incorrect immediate PC transfer, marker="+g.R[7]+", CPSR="+g.CPSR);
    }
    public static void main(String[] args){
        int variant=Integer.parseInt(args[0]);
        Game g=new Game(new byte[0]);
        if(variant==2){
            result(g,0x36,false);
            g=new Game(new byte[0]);g.psr(0x4000001f);
        }
        if(variant==4){
            g.psr(0x13);g.msr(0x3f,15,1);
        }
        result(g,variant==4?0x77:0x60+variant,variant==4);
        System.out.println("PASS immediate ARM PC-relative transfer, with exact condition and restored mode");
    }
}
