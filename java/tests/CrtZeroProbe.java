package com.gba2apk.game;

public final class CrtZeroProbe {
    public static void main(String[] args){
        int dst=Integer.parseInt(args[0]),length=Integer.parseInt(args[1]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError();
        Game g=new Game(new byte[0]);
        for(int at=-4;at<=length+8;at+=4)g.ww(dst+at,0x4572229c+at);
        g.stepFrame(700000);
        for(int at=-4;at<=length+8;at+=4){
            int expected=at>=0&&at<length?0:0x4572229c+at;
            if(g.rw(dst+at)!=expected)throw new AssertionError("wrong zero range at "+at);
        }
        System.out.println("PASS zero-only startup clears precisely its range without a cartridge");
    }
}
