package com.gba2apk.game;
/** Capture exactly the same words as the synthetic mGBA snapshot helper. */
public final class BurstWitness {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached only");
        Game g=new Game(new byte[0]);
        if(args[0].equals("on"))g.enableExperimentalFastCopyBurst();
        g.stepLogicFrame(700000);
        int base=0x02000400;
        if(g.rw(base+20)!=0x7c592ab1)throw new AssertionError("guest did not finish");
        for(int off:new int[]{0,4,8,12,16,20,0x3c,0x40,0x44,0x48})
            System.out.printf("%08x%s",g.rw(base+off),off==0x48?"\n":" ");
    }
}
