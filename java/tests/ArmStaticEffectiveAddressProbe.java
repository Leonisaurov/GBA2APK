package com.gba2apk.game;

import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.List;

public final class ArmStaticEffectiveAddressProbe {
    private static final int WORD=0xd34f8701,NEIGHBOR=0x179c2f88,BASE=0x08000700;
    private static void check(boolean ok,String why){if(!ok)throw new AssertionError(why);}
    private static Game run(byte[] rom,int entry){
        Game g=new Game(rom);g.R[15]=entry;g.CPSR=0x1f;
        check(Program.run(g,entry)>0,"missing translated block");
        return g;
    }
    private static void expect(byte[] rom,int entry,int word,int base,int index,int status,String name,List<String> gaps){
        try{
            Game g=run(rom,entry);
            check(g.R[0]==word&&g.R[2]==base&&g.R[3]==index&&g.CPSR==status,"wrong data/base/index/flags: "+name);
        }catch(IllegalStateException current){
            if(!Program.NO_CARTRIDGE||!current.getMessage().contains("cartucho"))throw current;
            gaps.add(name+": "+current.getMessage());
        }
    }
    private static void denied(byte[] rom,int entry,String name){
        try{run(rom,entry);throw new AssertionError(name+" unexpectedly admitted a detached read");}
        catch(IllegalStateException expected){if(!expected.getMessage().contains("cartucho"))throw expected;}
    }
    public static void main(String[] args)throws Exception{
        check(Program.NO_CARTRIDGE==(args.length==0),"invalid harness mode");
        byte[] rom=args.length==0?new byte[0]:Files.readAllBytes(Paths.get(args[0]));
        List<String> gaps=new ArrayList<>();
        expect(rom,0x08000300,WORD,BASE,8,0x1f,"LSR32",gaps);
        expect(rom,0x08000340,WORD,BASE+1,0xc0000000,0x1f,"ASR32",gaps);
        if(Program.NO_CARTRIDGE)denied(rom,0x08000480,"conditionally produced ASR32 index");
        else expect(rom,0x08000480,WORD,BASE+1,0xc0000000,0x1f,"conditional producer control",gaps);
        if(Boolean.getBoolean("gba2apk.shift32Only")){
            if(!gaps.isEmpty())throw new AssertionError("detached shift #32 gaps: "+gaps);
            System.out.println("PASS ARM static LSR#32 and ASR#32");
            return;
        }
        expect(rom,0x08000380,WORD,BASE+2,-4,0xa000001f,"RRX carry set",gaps);
        expect(rom,0x08000400,Integer.rotateRight(WORD,16),BASE,2,0x1f,"ROR16 bus",gaps);

        if(Program.NO_CARTRIDGE){
            denied(rom,0x080003c0,"opposite carry");
            denied(rom,0x08000440,"unwitnessed neighbor index");
        }else{
            Game opposite=run(rom,0x080003c0);
            // C=0 changes the effective address by bit 31. The ordinary
            // cartridge-backed Game bus aliases that bit, not the static witness.
            check(opposite.R[0]==WORD&&opposite.R[2]==BASE+2&&opposite.R[3]==-4&&opposite.CPSR==0x8000001f,
                "opposite carry preserves ordinary bus mirror and flags");
            Game neighbor=run(rom,0x08000440);
            check(neighbor.R[0]==Integer.rotateRight(NEIGHBOR,16)&&neighbor.CPSR==0x1f,
                "mutated index must select next physical word");
        }
        if(!gaps.isEmpty())throw new AssertionError("detached static-address gaps: "+gaps);
        System.out.println("PASS ARM LSR32/ASR32/RRX carry and physical word rotation, with controls");
    }
}
