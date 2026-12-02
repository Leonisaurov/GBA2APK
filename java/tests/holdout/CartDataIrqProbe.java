package com.gba2apk.game;
final class CartDataIrqProbe {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        Game g=new Game(new byte[0]);
        g.stepLogicFrame(700000);
        if(g.pc()!=Integer.parseInt(args[0],16)||g.rw(0x02000a14)!=0x7c592ab1)
            throw new AssertionError("did not complete");
        int[] offsets={0,4,8,12,16,20,0x3c,0x40,0x44,0x48};
        for(int i=0;i<offsets.length;i++)System.out.printf(java.util.Locale.ROOT,"%s%08x",i==0?"":" ",g.rw(0x02000a00+offsets[i]));
        System.out.println();
    }
}
