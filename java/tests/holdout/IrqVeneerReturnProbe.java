package com.gba2apk.game;

final class IrqVeneerReturnProbe {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("wrong contract");
        Game g=new Game(new byte[0]);
        for(int i=0;i<4;i++)g.stepLogicFrame(700000);
        int expected=args[0].equals("1")?0x2000003f:0x6000003f;
        if(g.CPSR!=expected)throw new AssertionError("restored main CPSR "+Integer.toHexString(g.CPSR));
        int[] offsets={0,4,8,12,16,20,0x3c,0x40,0x44,0x48};
        for(int i=0;i<offsets.length;i++)
            System.out.printf(java.util.Locale.ROOT,"%s%08x",i==0?"":" ",g.rw(0x02000600+offsets[i]));
        System.out.println();
    }
}
