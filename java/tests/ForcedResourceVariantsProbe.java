package com.gba2apk.game;

public final class ForcedResourceVariantsProbe {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected detached code");
        int dest=Integer.parseInt(args[0]),seed=Integer.parseInt(args[1]);
        for(int chosen:new int[]{0,seed-1,seed,seed+1,65535}){
            Game g=new Game(new byte[0]);
            g.R[0]=chosen;g.wh(dest-2,0x4c8b);g.wh(dest+16,0x7931);
            g.stepFrame(700000);
            int offset=chosen==seed?18:2;
            for(int i=0;i<16;i++)if(g.rb(dest+i)!=Integer.parseInt(args[offset+i]))
                throw new AssertionError("resource selector "+chosen+", byte "+i);
            if(g.ldrh(dest-2)!=0x4c8b||g.ldrh(dest+16)!=0x7931)
                throw new AssertionError("resource wrote outside destination");
        }
        System.out.println("PASS routed common and explicit rare states through different compiled resource formats; exact output and guards");
    }
}
