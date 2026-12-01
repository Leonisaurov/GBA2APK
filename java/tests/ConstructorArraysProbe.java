package com.gba2apk.game;
public final class ConstructorArraysProbe {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("no cartridge required");
        Game g=new Game(new byte[0]);g.stepFrame(700000);
        int addr=Integer.parseInt(args[0]);
        for(int i=1;i<args.length;i++)if(g.rw(addr+4*(i-1))!=Integer.parseInt(args[i]))
            throw new AssertionError("constructor "+i+" not run");
        System.out.println("PASS all "+(args.length-1)+" constructors ran, including ARM and Thumb, with no cartridge");
    }
}
