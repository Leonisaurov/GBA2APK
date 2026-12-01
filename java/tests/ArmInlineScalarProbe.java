package com.gba2apk.game;

public final class ArmInlineScalarProbe {
    public static void main(String[] args){
        int n=Integer.parseInt(args[0]);Game g=new Game(new byte[0]);
        if(n==5){
            try{g.stepFrame(700000);throw new AssertionError("arbitrary untyped word was copied");}
            catch(IllegalStateException e){
                if(!e.getMessage().contains("lectura de cartucho no traducida")||g.R[1]!=0x0e005555)throw e;
            }
            System.out.println("PASS only the proved scalar is exposed; arbitrary bytes stay unavailable");
            return;
        }
        g.stepFrame(700000);
        if(n>=6){
            int base=6+n%6,address=(n==6?0x0a000000:0x0c000000)+0x100+n*40+20;
            if(!Program.NO_CARTRIDGE||g.R[1]!=0xbeef||g.R[base]!=address)
                throw new AssertionError("mirrored scalar or architectural address mismatch");
            System.out.println("PASS a bounded scalar is reconstructed through a cartridge mirror");
            return;
        }
        if(!Program.NO_CARTRIDGE||g.R[1]!=0x0e005555||g.R[2]!=0x04000130||g.R[3]!=0x1f2e)
            throw new AssertionError("incorrect ADR-based scalar reads with empty profile and no cartridge");
        System.out.println("PASS three guarded scalar reads from an ADR literal island, without cartridge");
    }
}
