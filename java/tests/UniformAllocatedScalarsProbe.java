package com.gba2apk.game;

import java.nio.file.Files;
import java.nio.file.Paths;

public final class UniformAllocatedScalarsProbe {
    private static void missing(Runnable action){
        try{action.run();throw new AssertionError("unproved scalar record exposed");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
    }
    public static void main(String[] args)throws Exception{
        byte[] rom=Program.NO_CARTRIDGE?new byte[0]:Files.readAllBytes(Paths.get(args[0]));
        int obj=Integer.parseInt(args[1]),reg=Integer.parseInt(args[2]),sr=Integer.parseInt(args[3]),dr=Integer.parseInt(args[4]),
            off=Integer.parseInt(args[5]),size=Integer.parseInt(args[6]),tag=Integer.parseInt(args[7]),source=Integer.parseInt(args[8]),
            pc=Integer.parseInt(args[9]),stop=Integer.parseInt(args[10]),protect=0x6ac5c231;
        Game g=new Game(rom);
        g.ww(obj+off-4,protect);g.ww(obj+off+16,protect);
        if(Integer.parseInt(args[11])!=0){
            missing(()->g.stepLogicFrame(700000));
            if(g.rw(obj+off)!=0)throw new AssertionError("invalid tuple wrote partial field");
            System.out.println("PASS mixed scalar tuple keeps strict fallback");
            return;
        }
        g.stepLogicFrame(700000);
        for(int i=0;i<16;i+=4)if(g.rw(obj+off+i)!=tag)throw new AssertionError("wrong uniform field "+i);
        if(g.rw(obj+off-4)!=protect||g.rw(obj+off+16)!=protect||g.R[15]!=stop||g.R[sr]!=tag||g.R[dr]!=obj+off+12||g.R[reg]!=obj)
            throw new AssertionError("writeback, ABI or field bounds changed");
        System.out.printf("field=%d flags=%08x source=%08x destination=%08x pc=%08x\n",tag,g.CPSR,g.R[sr],g.R[dr],g.R[15]);
        if(Program.NO_CARTRIDGE){
            for(int wrong:new int[]{obj,obj+4,0x0203fff8}){
                Game bad=new Game(rom);bad.R[reg]=wrong;bad.CPSR|=Game.CPSR_T;bad.R[15]=pc;
                bad.ww(obj-4,8);bad.ww(obj+off,protect);
                missing(()->Program.run(bad,pc|1));
                if(bad.rw(obj+off)!=protect)throw new AssertionError("invalid heap extent caused partial write");
            }
            missing(()->g.rw(source));missing(()->g.rw(source+12));
        }
    }
}
