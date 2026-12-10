package com.gba2apk.game;
final class AotDataWaitProbe {
    public static void main(String[] args){
        Game g=new Game(new byte[0]);g.stepLogicFrame(700000);
        if(!Program.NO_CARTRIDGE||g.rw(0x02000b14)!=0x7c592ab1)throw new AssertionError("no terminal");
        System.out.printf(java.util.Locale.ROOT,"%d %08x %08x%n",g.rw(0x02000b00),g.rw(0x02000b04),g.rw(0x02000b48));
    }
}
