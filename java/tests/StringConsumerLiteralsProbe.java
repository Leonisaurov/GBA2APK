package com.gba2apk.game;
public final class StringConsumerLiteralsProbe {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached required");
        int addr=Integer.parseInt(args[0]),size=Integer.parseInt(args[1]);
        Game g=new Game(new byte[0]);
        g.R[8]=0x156abcde;g.R[11]=0x29876543;
        int oldSp=g.R[13];
        if(Integer.parseInt(args[2])!=0){
            try{g.stepLogicFrame(700000);throw new AssertionError("unproved string exposed");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
            System.out.println("PASS malformed split restore uses original strict lookup");
            return;
        }
        g.stepLogicFrame(700000);
        if(g.R[8]!=0x156abcde||g.R[11]!=0x29876543||g.R[13]!=oldSp)
            throw new AssertionError("original callee registers or SP changed");
        if(g.R[6]!=size||g.rb(addr+size)!=0)throw new AssertionError("compiled strlen input");
        try{g.rb(addr+size+1);throw new AssertionError("unclassified byte exposed");}
        catch(IllegalStateException correct){}
        System.out.println("PASS compiled strlen consumed "+size+" classified bytes without exposing its neighbor");
    }
}
