package com.gba2apk.game;

import java.nio.file.Files;
import java.nio.file.Paths;

public final class ArmDerivedWritebackProbe {
    private static final int BASE=0x08000600,WORD=0xd34f8701,WRAM=0x923455b1;
    private static void equal(String why,int actual,int expected){
        if(actual!=expected)throw new AssertionError(String.format("%s: %08x != %08x",why,actual,expected));
    }
    private static Game execute(byte[] rom,int pc,boolean zero){
        Game game=new Game(rom);
        game.CPSR=0x1f|(zero?0x40000000:0);int status=game.CPSR;
        game.ww(0x02000000,WRAM); game.R[4]=0x01fffffc; game.R[15]=pc;
        try{if(Program.run(game,pc)==0)throw new AssertionError("missing translated ARM block");}
        catch(IllegalStateException failure){throw new AssertionError(String.format("block %08x failed",pc),failure);}
        equal("unchanged flags",game.CPSR,status);
        return game;
    }
    public static void main(String[] args)throws Exception{
        if(Program.NO_CARTRIDGE!=(args.length==0))throw new AssertionError("invalid harness mode");
        byte[] rom=args.length==0?new byte[0]:Files.readAllBytes(Paths.get(args[0]));
        Game wram=execute(rom,0x08000380,false);
        equal("clobber uses WRAM, not original literal",wram.R[3],WRAM);
        equal("normal bus path updates base",wram.R[2],0x02000000);
        Game pair=execute(rom,0x08000300,false);
        equal("loaded value wins Rd==Rn for existing ARM model",pair.R[0],WORD);
        equal("second load at derived base−3+3",pair.R[4],WORD);
        equal("distinct Rn receives effective address",pair.R[2],BASE);
        equal("original base copied independently",pair.R[3],BASE);
        Game alias=execute(rom,0x08000340,false);
        equal("rotated alias result",alias.R[0],Integer.rotateRight(WORD,16));
        Game skipped=execute(rom,0x08000380,true);
        equal("ROM result with conditional clobber skipped",skipped.R[3],Integer.rotateRight(WORD,8));
        equal("pre-indexed ROM base writeback",skipped.R[2],BASE+1);
        equal("ADD #206 then descending alias",
            execute(rom,0x08000400,false).R[0],WORD);
        equal("descending alias lane +2",
            execute(rom,0x08000440,false).R[0],Integer.rotateRight(WORD,16));
        Game descending=execute(rom,0x08000480,false);
        equal("descending distinct Rn",descending.R[2],BASE);
        equal("descending distinct Rd",descending.R[0],WORD);
        System.out.println("PASS ARM pre-indexed literal/derived writeback, flags and fallback");
    }
}
