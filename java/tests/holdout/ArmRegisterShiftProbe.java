package com.gba2apk.game;
final class ArmRegisterShiftProbe {
    public static void main(String[] args){
        Game g=new Game(new byte[0]);
        g.stepLogicFrame(700000);
        if(!Program.NO_CARTRIDGE || g.rw(0x02000b14)!=0x7c592ab1)
            throw new AssertionError("no detached terminal");
        int[] offsets={0,4,8,12,16,20,0x3c,0x40,0x44,0x48};
        for(int i=0;i<offsets.length;i++)
            System.out.printf(java.util.Locale.ROOT,"%s%08x",i==0?"":" ",g.rw(0x02000b00+offsets[i]));
        System.out.println();
    }
}
