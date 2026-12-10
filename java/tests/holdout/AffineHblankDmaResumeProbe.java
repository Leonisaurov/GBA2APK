package com.gba2apk.game;
final class AffineHblankDmaResumeProbe {
    public static void main(String[] args){
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected detached");
        if(args.length==1&&args[0].equals("timed"))g.enableExperimentalTimedRamDma();
        g.stepLogicFrame(300000);
        int p=0x02000b00;
        if(g.rw(p+20)!=0x7c592ab1)throw new AssertionError("guest did not publish result");
        System.out.printf(java.util.Locale.ROOT,"%08x %08x %08x%n",g.rw(p),g.rw(p+4),g.rw(p+8));
    }
}
