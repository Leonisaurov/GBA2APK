package com.gba2apk.game;
public final class ComputedBucketVtablesProbe {
    public static void main(String[] args){
        int node=Integer.parseInt(args[0]),link=Integer.parseInt(args[1]),
            table=Integer.parseInt(args[2]),result=Integer.parseInt(args[3]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge still attached");
        Game g=new Game(new byte[0]);g.stepLogicFrame(700000);
        if(g.R[7]!=result||g.rw(node)!=0||g.rw(node+4)!=link||g.rw(node+8)!=0x68||g.rw(node+12)!=table)
            throw new AssertionError("callback or linked-node fields changed");
        try{g.rw(table+20);throw new AssertionError("method was made a globally readable word");}
        catch(IllegalStateException correct){}
        System.out.println("PASS ROM detached: computed interrupt link and scoped vtable dispatch exact");
    }
}
