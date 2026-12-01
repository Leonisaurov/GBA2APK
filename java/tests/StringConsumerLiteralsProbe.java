package com.gba2apk.game;
public final class StringConsumerLiteralsProbe {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached required");
        int addr=Integer.parseInt(args[0]),size=Integer.parseInt(args[1]);
        Game g=new Game(new byte[0]);g.stepLogicFrame(700000);
        if(g.R[6]!=size||g.rb(addr+size)!=0)throw new AssertionError("compiled strlen input");
        try{g.rb(addr+size+1);throw new AssertionError("unclassified byte exposed");}
        catch(IllegalStateException correct){}
        System.out.println("PASS compiled strlen consumed "+size+" classified bytes without exposing its neighbor");
    }
}
