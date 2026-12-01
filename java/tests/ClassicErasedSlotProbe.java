package com.gba2apk.game;

public final class ClassicErasedSlotProbe {
    private static void missing(Runnable action){
        try{action.run();throw new AssertionError("unproved archive read succeeded");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
    }
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("requires an immutable detached game");
        int obj=Integer.parseInt(args[0]),scan=Integer.parseInt(args[1]),first=Integer.parseInt(args[2]),
            magic=Integer.parseInt(args[3]),outside=Integer.parseInt(args[4]),reject=Integer.parseInt(args[5]);
        int saved=0x5aa55aa5;
        Game g=new Game(new byte[0]);g.ww(obj+68,saved);
        if(reject!=0){
            missing(()->g.stepLogicFrame(700000));
            if(g.rw(obj+68)!=saved)throw new AssertionError("an existing archive must not be silently accepted or overwritten");
            System.out.println("PASS active cartridge archive retains strict fallback");
            return;
        }
        g.stepLogicFrame(700000);
        if(g.R[15]!=scan+76||g.R[0]!=outside||g.R[3]!=outside||g.R[2]!=magic+1||g.rw(obj+68)!=saved)
            throw new AssertionError("normal fallthrough, compatible bus words or live registers changed");
        missing(()->g.rw(first));
        g.CPSR|=Game.CPSR_T;g.R[15]=scan;
        if(Program.run(g,scan|1)==0||g.R[1]!=-1||g.R[15]!=scan+12)
            throw new AssertionError("in-file erased word or tag mismatch branch was changed");
        g.R[15]=scan+12;g.R[2]=first;g.R[3]=0x100;
        missing(()->Program.run(g,(scan+12)|1));
        g.R[15]=scan+12;g.R[2]=first+4;g.R[3]=magic;
        missing(()->Program.run(g,(scan+12)|1));
        System.out.println("PASS immutable classic slots, erased/inactive words, exact fallthrough and scoped guards");
    }
}
