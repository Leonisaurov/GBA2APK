package com.gba2apk.game;
public final class RootedOptInProbe {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("must be detached");
        Game g=new Game(new byte[0]);
        boolean rejected=args[0].equals("reject");
        try{
            g.stepLogicFrame(300000);
            if(rejected||g.rw(0x02000000)!=77)throw new AssertionError("wrong runtime result");
        }catch(IllegalStateException e){
            if(!rejected||!e.getMessage().contains("lectura de cartucho no traducida"))throw e;
            if(g.rw(0x02000000)!=0)throw new AssertionError("unexpected guest store");
        }
        System.out.println("LDR-PC root evidence: "+(rejected?"declined, original read unresolved":"completed, EWRAM=77"));
    }
}
