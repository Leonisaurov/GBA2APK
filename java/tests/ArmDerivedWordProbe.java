package com.gba2apk.game;

import java.nio.file.Files;
import java.nio.file.Paths;

public final class ArmDerivedWordProbe {
    private static final int WORD=0xd34f8701, WRAM_WORD=0x923455b1;
    private static int run(byte[] rom,int address,boolean zero){
        Game game=new Game(rom);
        game.wh(0x02000000,WRAM_WORD);game.wh(0x02000002,WRAM_WORD>>>16);
        int status=0x1f|(zero?0x40000000:0);
        game.CPSR=status;
        game.R[4]=0x01fffffd; // clobbered source +3 is exactly EWRAM start
        game.R[15]=address;
        if(Program.run(game,address)==0||game.CPSR!=status)
            throw new AssertionError("missing ARM block or changed flags");
        return game.R[3];
    }
    private static void equal(String what,int actual,int expected){
        if(actual!=expected)throw new AssertionError(String.format("%s: %08x != %08x",what,actual,expected));
    }
    private static void expectRead(byte[] rom,int address,boolean zero,String name,int value){
        try{equal(name,run(rom,address,zero),value);}
        catch(IllegalStateException failure){throw new AssertionError(name+": bounded derived read did not run",failure);}
    }
    public static void main(String[] args)throws Exception{
        if(Program.NO_CARTRIDGE!=(args.length==0))throw new AssertionError("invalid harness mode");
        byte[] rom=args.length==0?new byte[0]:Files.readAllBytes(Paths.get(args[0]));
        // In both modes this control must take the newer WRAM source, not the literal.
        expectRead(rom,0x08000380,false,"taken conditional clobber",WRAM_WORD);
        if(Program.NO_CARTRIDGE){
            try{
                run(rom,0x080003c0,false);
                throw new AssertionError("physical ROM word was incomplete but ran");
            }catch(IllegalStateException expected){
                if(!expected.getMessage().contains("cartucho"))throw expected;
            }
        }
        expectRead(rom,0x08000300,false,"base-3+3",WORD);
        expectRead(rom,0x08000340,false,"base-3+4 rotated",Integer.rotateRight(WORD,8));
        expectRead(rom,0x08000380,true,"skipped conditional clobber",WORD);
        System.out.println("PASS derived ARM word addresses, rotation, conditional invalidation"+
            (Program.NO_CARTRIDGE?" without ROM":" with ROM"));
    }
}
