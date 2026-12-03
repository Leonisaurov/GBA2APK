package com.gba2apk.game;
public final class Probe {
 public static void main(String[] args) {
    if (!Program.NO_CARTRIDGE) throw new AssertionError("cart");
    Game g = new Game(new byte[0]);
    for(int i=0;i<2;i++)g.stepLogicFrame(300000);
    if(g.rw(0x02003000)!=0x2495fc9a||g.rw(0x02003000+513*4)!=0x7d94a6be)
        throw new AssertionError("guest did not write complete result");
    for(int i=1;i<=512;i++)System.out.printf("%08x%n",g.rw(0x02003000+i*4));
 }
}
