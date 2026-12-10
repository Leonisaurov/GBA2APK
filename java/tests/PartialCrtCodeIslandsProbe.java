package com.gba2apk.game;

public final class PartialCrtCodeIslandsProbe {
    public static void main(String[] args){
        int base=Integer.parseInt(args[0]),arm=Integer.parseInt(args[1]),thumb=Integer.parseInt(args[2]),
            opaque=Integer.parseInt(args[3]),word=Integer.parseInt(args[4]),tag=Integer.parseInt(args[5]);
        Game g=new Game(new byte[0]);g.stepFrame(700000);
        if(g.R[5]!=word||g.R[6]!=tag)throw new AssertionError("mixed startup did not run both closed islands");
        if(g.rw(base+0x40)!=word)throw new AssertionError("verified literal missing");
        for(int off:new int[]{0,0x44,0x1018}){
            try{g.rb(base+off);throw new AssertionError("unclassified data was exposed");}
            catch(IllegalStateException expected){
                if(!expected.getMessage().contains("no convertido"))throw expected;
            }
        }
        if(Program.run(g,opaque)!=0)throw new AssertionError("unproved entry was dispatched");
        // A late write must still invalidate a previously installed island.
        g.ww(arm,0);
        try{Program.run(g,arm);throw new AssertionError("mutated island ran");}
        catch(IllegalStateException expected){
            if(!expected.getMessage().contains("no preparada"))throw expected;
        }
        System.out.println("PASS translated ARM and Thumb islands, exact literals, and guarded unknown data/code after startup");
    }
}
