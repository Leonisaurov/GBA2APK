package com.gba2apk.game;
final class MixedTimerProbe {
 public static void main(String[] args) {
  if (!Program.NO_CARTRIDGE) throw new AssertionError("cart");
  Game g=new Game(new byte[0]);
  final int[] prefix={0};
  final int addressExpected=Integer.decode(args[0]);
  g.wordObserver=(read,address,value)->{if(!read&&address==addressExpected&&value==12)prefix[0]++;};
  for(int i=0;i<4;i++)g.stepLogicFrame(300000);
  if(prefix[0]!=1)throw new AssertionError("prefix wasnt executed once");
  for(int i:new int[]{0,4,8,12,16,20,60,64})System.out.printf("%08x ",g.rw(0x02000600+i));
  System.out.println();
 }
}
