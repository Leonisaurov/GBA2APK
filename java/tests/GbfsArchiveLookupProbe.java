package com.gba2apk.game;

public final class GbfsArchiveLookupProbe {
    private static void missing(Runnable action){
        try{action.run();throw new AssertionError("untyped cart read succeeded");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
    }
    public static void main(String[] args){
        int leaf=Integer.parseInt(args[0]),resume=Integer.parseInt(args[1]),
            archive=Integer.parseInt(args[2]),tail=Integer.parseInt(args[3]);
        Game g=new Game(new byte[0]);
        if(Integer.parseInt(args[4])!=0){
            missing(()->g.stepLogicFrame(700000));
            System.out.println("PASS malformed first archive retains strict fallback");
            return;
        }
        int sp=g.R[13],reg4=g.R[4],reg5=g.R[5],reg6=g.R[6];
        g.stepLogicFrame(700000);
        if(g.R[0]!=archive||g.R[15]!=resume||g.R[13]!=sp||g.R[4]!=reg4||g.R[5]!=reg5||g.R[6]!=reg6||
            (g.CPSR&(Game.Z|Game.C|Game.N|Game.V))!=(Game.Z|Game.C))
            throw new AssertionError("GBFS result, flag state or ABI changed");
        missing(()->g.rw(tail));
        if(archive!=0)missing(()->g.rw(archive+16));
        g.R[0]=0x08000000;g.R[1]=0x0a000000;g.R[2]=0x456e6950;g.R[3]=0;g.R[4]=g.R[13]-16;
        g.ww(g.R[4],0); // does not satisfy original live stack magic
        g.CPSR|=Game.CPSR_T;g.R[15]=leaf+38;missing(()->Program.run(g,(leaf+38)|1));
        System.out.println("PASS GBFS first exact hit/miss, ABI/flags, strict cart reads and live guard");
    }
}
