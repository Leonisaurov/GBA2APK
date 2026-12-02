package com.gba2apk.game;
final class CartDataIrqProbe {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        Game g=new Game(new byte[0]);
        int[] interrupts={0};
        g.blockObserver=key->{if(key==0x08000600)interrupts[0]++;};
        g.stepLogicFrame(700000);
        if(interrupts[0]!=1||(g.CPSR&Game.CPSR_T)!=0)throw new AssertionError("IRQ not delivered once or wrong final ISA");
        if(g.pc()!=Integer.parseInt(args[0],16)||g.rw(0x02000a14)!=0x7c592ab1)
            throw new AssertionError("did not complete");
        int[] offsets={0,4,8,12,16,20,0x3c,0x40,0x44,0x48};
        for(int i=0;i<offsets.length;i++)System.out.printf(java.util.Locale.ROOT,"%s%08x",i==0?"":" ",g.rw(0x02000a00+offsets[i]));
        // Isolate the existing dispatch accounting: exercise the identical
        // guest instructions, but do not advance timers or deliver IRQs.
        Game isolated=new Game(new byte[0]);
        int charge=0;boolean measure=false;
        for(int n=0;n<256;n++){
            int pc=isolated.pc();
            if(pc==0x08000300)measure=true;
            if(pc==0x08000500)break;
            int used=Program.run(isolated,pc|((isolated.CPSR&Game.CPSR_T)!=0?1:0));
            if(used<=0)throw new AssertionError("missing isolated dispatch");
            if(measure)charge+=used;
        }
        if(isolated.pc()!=0x08000500||isolated.R[3]!=12||isolated.rw(0x02000a0c)!=0x5aa57491)
            throw new AssertionError("isolated control changed guest instructions");
        System.out.printf(java.util.Locale.ROOT," %08x%n",charge);
    }
}
