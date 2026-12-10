package com.gba2apk.game;

public final class GbfsMemberLookupProbe {
    private static void missing(Runnable action){
        try{action.run();throw new AssertionError("untyped cart read succeeded");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
    }
    public static void main(String[] args){
        int dst=Integer.parseInt(args[0]),resume=Integer.parseInt(args[1]),
            archive=Integer.parseInt(args[2]),leaf=Integer.parseInt(args[3]);
        Game g=new Game(new byte[0]);
        int sp=g.R[13];
        if(Integer.parseInt(args[8])!=0){
            missing(()->g.stepLogicFrame(700000));
            if(g.rw(dst)!=0)throw new AssertionError("unexpected result from unproved comparator");
            System.out.println("PASS unproved member comparator retains strict fallback");
            return;
        }
        g.stepLogicFrame(700000);
        if(g.R[15]!=resume||g.R[13]!=sp)throw new AssertionError("member lookup CFG/stack changed");
        for(int i=0;i<4;i++)if(g.rw(dst+i*4)!=Integer.parseInt(args[4+i]))
            throw new AssertionError("wrong GBFS member address for query "+i+": "+Integer.toHexString(g.rw(dst+i*4)));
        missing(()->g.rb(archive+32)); // name bytes are not registered as generic ROM access
        missing(()->g.rw(archive+96)); // nor the object's payload
        g.CPSR|=Game.CPSR_T;g.R[15]=leaf;g.R[0]=archive;g.R[14]=0x08000301;
        missing(()->Program.run(g,leaf|1));
        System.out.println("PASS both real entries, absent and prefix-only queries plus scoped strict reads");
    }
}
