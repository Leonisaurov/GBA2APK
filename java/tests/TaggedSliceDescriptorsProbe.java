package com.gba2apk.game;
public final class TaggedSliceDescriptorsProbe {
    public static void main(String[] args){
        int tag=Integer.parseInt(args[0]),payload=Integer.parseInt(args[1]),length=Integer.parseInt(args[2]),
            record=Integer.parseInt(args[3]),ram=Integer.parseInt(args[4]);
        if(!Program.NO_CARTRIDGE) throw new AssertionError("cartridge still attached");
        Game g=new Game(new byte[0]);g.stepLogicFrame(700000);
        if(g.R[0]!=tag||g.R[1]!=payload||g.R[2]!=length)
            throw new AssertionError("wrong descriptor fields");
        for(int address:new int[]{payload,record,record+8}){
            try{g.rb(address);throw new AssertionError("unscoped resource read");}
            catch(IllegalStateException correct){}
        }
        g=new Game(new byte[0]);g.R[0]=1;
        g.ww(ram,0x02000abc);g.ww(ram+4,513);g.ww(ram+8,9);g.stepLogicFrame(700000);
        if(g.R[0]!=9||g.R[1]!=0x02000abc||g.R[2]!=513)
            throw new AssertionError("ordinary RAM fallback changed");
        System.out.println("PASS ROM detached: exact tag, pointer and length; ordinary RAM fallback and opaque payload preserved");
    }
}
