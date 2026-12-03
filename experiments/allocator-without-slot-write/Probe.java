package com.gba2apk.game;

import java.util.ArrayList;
import java.util.Arrays;

final class Probe {
    static final int ROW=0x02000000,TARGET=0x080001c1;
    static final class Run {
        final Game game=new Game(new byte[0]);
        final ArrayList<String> stores=new ArrayList<>();
        int initial,freed,reused,join;
        boolean lease=true;
        Run(int selector){
            game.CPSR=0x1f;game.R[2]=selector;game.R[3]=1;
            game.wordObserver=(read,address,value)->{if(!read)stores.add(address+":"+value);};
            game.blockObserver=pc->{
                if(pc==0x08000100){initial++;eq(game.R[0],ROW,"row carried in allocator register");eq(game.R[3],1,"starts owned");}
                if(pc==0x08000120){freed++;eq(game.R[3],1,"free precondition");}
                // This original instruction boundary is just after register-only
                // release, before row reuse. The test knows its semantics from
                // fixture source, not from a heuristic on register contents.
                if(pc==0x08000160){
                    reused++;eq(game.R[3],0,"actual release retired");
                    lease=false; // stand-in for semantic revoke, never part of Game
                }
                if(pc==0x08000180){join++;eq(game.R[3],1,"row ready again");}
            };
            game.stepLogicFrame(700000);
        }
    }
    static void eq(int found,int wanted,String why){if(found!=wanted)throw new AssertionError(why+": "+found);}
    static void check(boolean good,String why){if(!good)throw new AssertionError(why);}
    public static void main(String[] args){
        Run stay=new Run(1),reuse=new Run(0);
        eq(stay.initial,1,"stay initial");eq(reuse.initial,1,"reuse initial");
        eq(stay.freed,0,"stay free");eq(reuse.freed,1,"reuse free");
        eq(stay.reused,0,"stay reuse");eq(reuse.reused,1,"reuse edge");
        eq(stay.join,1,"stay joined");eq(reuse.join,1,"reuse joined");
        check(stay.lease&&!reuse.lease,"semantic revocation occurs only on recycle edge");
        check(stay.stores.equals(reuse.stores)&&stay.stores.size()==1&&
            stay.stores.get(0).equals((ROW+4)+":"+TARGET),"no cache of writes distinguishes lifetimes");
        eq(stay.game.rw(ROW+4),TARGET,"original callback remains");
        check(Arrays.equals(stay.game.ewram,reuse.game.ewram)&&Arrays.equals(stay.game.iwram,reuse.game.iwram),
            "terminal RAM identical");
        check(Arrays.equals(stay.game.R,reuse.game.R)&&stay.game.CPSR==reuse.game.CPSR,
            "terminal registers and CPSR identical");
        System.out.println("PASS original AOT register-only reuse: retire edge differs; writes, RAM and terminal registers do not");
    }
}
