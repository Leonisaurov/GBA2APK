package com.gba2apk.game;

import java.nio.file.Files;
import java.nio.file.Paths;

public final class OrdinaryCartModeProbe {
    private static void missing(Runnable action){
        try{action.run();throw new AssertionError("unproved mode probe succeeded");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
    }
    public static void main(String[] args)throws Exception{
        byte[] rom=Program.NO_CARTRIDGE?new byte[0]:Files.readAllBytes(Paths.get(args[0]));
        int obj=Integer.parseInt(args[1]),p=Integer.parseInt(args[2]),slot=Integer.parseInt(args[3]);
        Game g=new Game(rom);g.wb(obj+76,0xa9);
        if(Integer.parseInt(args[4])!=0){
            missing(()->g.stepLogicFrame(700000));
            if(g.rb(obj+76)!=0xa9)throw new AssertionError("wrong probe wrote result");
            System.out.println("PASS active/nonzero source retains original strict fallback");
            return;
        }
        g.stepLogicFrame(700000);
        if(g.R[15]!=p+56||g.rb(obj+76)!=0||g.rh(0x04000204)!=0x4317||g.R[4]!=1||g.R[1]!=slot)
            throw new AssertionError("ordinary cart result, wait-state write or live registers differ");
        System.out.printf("pc=%08x status=%d wait=%04x blend=%04x flags=%08x r2=%08x r3=%08x\n",
                g.R[15],g.rb(obj+76),g.rh(0x04000204),g.rh(0x04000052),g.CPSR,g.R[2],g.R[3]);
        if(Program.NO_CARTRIDGE){
            missing(()->g.rb(slot));missing(()->g.rb(slot+1));
            Game bad=new Game(rom);
            bad.CPSR|=Game.CPSR_T;bad.R[15]=p;bad.R[4]=2;bad.R[6]=obj;bad.wb(obj+76,0xa9);
            missing(()->Program.run(bad,p|1));
            if(bad.rb(obj+76)!=0xa9)throw new AssertionError("different marker sent to modeled hardware");
        }
    }
}
