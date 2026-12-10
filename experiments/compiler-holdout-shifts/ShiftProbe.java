package com.gba2apk.game;
import java.util.Arrays;
public final class ShiftProbe {
 public static void main(String[] args){
  if(!Program.NO_CARTRIDGE)throw new AssertionError("attached");
  Game g=new Game(new byte[0]);g.stepLogicFrame(300000);
  int[] expected={0x051ca7a1,0x80000001,1,0xc0000000,0,0xffffff80,0x7f,0x1357,0x2468,0x03254796,0x9e5305aa};
  int[] actual=new int[expected.length];for(int i=0;i<actual.length;i++)actual[i]=g.rw(0x020000fc+i*4);
  if(!Arrays.equals(actual,expected))throw new AssertionError(Arrays.toString(actual));
  System.out.printf("PASS detached frame=%d dispatched=%d%n",g.frames(),g.blocks());
 }
}
