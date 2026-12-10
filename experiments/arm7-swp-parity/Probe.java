package com.gba2apk.game;
public final class Probe {
 public static void main(String[] args) {
    if (!Program.NO_CARTRIDGE) throw new AssertionError("cart");
    Game g = new Game(new byte[0]);
    for(int i=0;i<2;i++)g.stepLogicFrame(300000);
    if(g.rw(0x02003000)!=0x37fa14b9||g.rw(0x02003000+1153*4)!=0xcf28b674)
        throw new AssertionError("guest did not write complete result");
    for(int i=1;i<=1152;i++)System.out.printf("%08x%n",g.rw(0x02003000+i*4));
 }
}
