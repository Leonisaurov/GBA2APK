package com.gba2apk.game;

import java.nio.file.Files;
import java.nio.file.Paths;

public final class ArmDerivedRegisterWordProbe {
    private static final int WORD=0x00000080,NEIGHBOR=0x179c2f88;
    private static void check(boolean ok,String why){if(!ok)throw new AssertionError(why);}
    private static Game start(byte[] rom,int entry){
        Game g=new Game(rom);g.R[15]=entry;g.R[1]=0;g.CPSR=0x1f;return g;
    }
    private static void denied(Runnable action){
        try{action.run();throw new AssertionError("unwitnessed cartridge read was exposed");}
        catch(IllegalStateException expected){if(!expected.getMessage().contains("cartucho"))throw expected;}
    }
    public static void main(String[] args)throws Exception{
        check(Program.NO_CARTRIDGE==(args.length==0),"invalid harness mode");
        byte[] rom=args.length==0?new byte[0]:Files.readAllBytes(Paths.get(args[0]));
        Game witnessed=start(rom,0x08000300);
        check(Program.run(witnessed,0x08000300)>0,"missing translated block");
        check(witnessed.R[0]==WORD&&witnessed.R[1]==0,"prove both loads (first sets CMP result)");
        check(witnessed.R[2]==0x080005f8&&witnessed.R[3]==0x080005f8&&witnessed.R[4]==2,
            "offset loads do not alter either base or index");
        Game other=start(rom,0x08000380);
        if(Program.NO_CARTRIDGE){
            denied(()->Program.run(other,0x08000380));
            denied(()->witnessed.rw(0x08000604));
        }else{
            Program.run(other,0x08000380);
            check(other.R[0]==NEIGHBOR,"different index actually maps to neighbor");
        }
        System.out.println("PASS ARM static R4 offset witnesses and unproved-index control");
    }
}
