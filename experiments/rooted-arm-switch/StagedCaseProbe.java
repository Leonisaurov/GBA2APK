package com.gba2apk.game;
public final class StagedCaseProbe {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("must be detached");
        Game g=new Game(new byte[0]);
        boolean rejected=args[0].equals("reject");
        try{
            g.stepLogicFrame(300000);
            if(rejected||g.rw(0x02000000)!=77||g.rw(0x02000200)!=0x1928af34)
                throw new AssertionError("incorrect stage result or failed return");
        }catch(IllegalStateException e){
            if(!rejected||!e.getMessage().contains("lectura de cartucho no traducida"))throw e;
            if(g.rw(0x02000000)!=0||g.rw(0x02000200)!=0)throw new AssertionError("unexpected guest store");
        }
        System.out.println(rejected?"detached denied ROM load before output":"detached original compiled ARM C writes 77 and returns");
    }
}
