package com.gba2apk.game;

import java.nio.file.Files;
import java.nio.file.Paths;

public final class MaxmodBankHeaderProbe {
    private static void missing(Runnable action){
        try{action.run();throw new AssertionError("unproved bank resource succeeded");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
    }
    private static Game at(byte[] rom,int pc,int bank,int state,int alloc){
        Game g=new Game(rom);g.CPSR|=Game.CPSR_T;g.R[15]=pc;
        // Real code uses positive SP offsets, so reserve the caller frame.
        g.R[13]-=32;g.ww(g.R[13]+12,state);g.R[0]=alloc;g.R[4]=bank;g.R[6]=state;
        g.ww(state+24,bank);g.ww(state+28,alloc);
        return g;
    }
    public static void main(String[] argv)throws Exception{
        byte[] rom=Program.NO_CARTRIDGE?new byte[0]:Files.readAllBytes(Paths.get(argv[0]));
        int pc=Integer.parseInt(argv[1]),stop=Integer.parseInt(argv[2]),bank=Integer.parseInt(argv[3]),
            samples=Integer.parseInt(argv[4]),modules=Integer.parseInt(argv[5]),state=0x02001300,alloc=0x03002500;
        Game g=at(rom,pc,bank,state,alloc);
        if(Integer.parseInt(argv[6])!=0){
            missing(()->Program.run(g,pc|1));
            if(g.rw(state+32)!=0)throw new AssertionError("unproved initializer wrote state");
            System.out.println("PASS malformed consumer stays strict");
            return;
        }
        for(int i=0;i<16&&g.R[15]!=stop;i++){
            if(Program.run(g,g.R[15]|1)==0)throw new AssertionError("missing original continuation");
        }
        if(g.R[15]!=stop||g.rw(state+32)!=bank||g.rw(state+36)!=samples||
            g.rw(state+40)!=modules||g.R[0]!=alloc||g.R[4]!=bank)
            throw new AssertionError(String.format("wrong header pc=%x stop=%x bank=%x samp=%d mod=%d alloc=%x r4=%x",g.R[15],stop,g.rw(state+32),g.rw(state+36),g.rw(state+40),g.R[0],g.R[4]));
        System.out.printf("fields=%08x,%d,%d flags=%08x r11=%08x\n",g.rw(state+32),g.rw(state+36),g.rw(state+40),g.CPSR,g.R[11]);
        if(Program.NO_CARTRIDGE){
            Game bad=at(rom,pc,bank,state,alloc);bad.ww(state+24,bank+4);
            missing(()->Program.run(bad,pc|1));
            if(bad.rw(state+32)!=0)throw new AssertionError("wrong bank state caused a partial store");
            missing(()->g.rh(bank));missing(()->g.rh(bank+2));missing(()->g.rw(bank+12));
        }
    }
}
