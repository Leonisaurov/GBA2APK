package com.gba2apk.game;
public final class MemmoveProbe {
 public static void main(String[] t){
  if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge retained");
  Game g=new Game(new byte[0]);g.stepLogicFrame(900000);
  int[][] cases={{12,8,19},{8,12,19},{10,8,15},{8,10,15},{10,7,13},{7,10,13},{20,20,31},{8,12,0}};
  for(int row=0;row<cases.length;row++){
   int[] c=cases[row];
   for(int i=0;i<64;i++){
    int orig=i>=c[0]&&i<c[0]+c[2]?c[1]+i-c[0]:i;
    int expected=((row*64+orig)*29+97)&255;
    int actual=g.rb(0x02000100+row*64+i);
    if(actual!=expected)throw new AssertionError("row="+row+" i="+i+" actual="+actual+" expect="+expected);
   }
  }
  if(g.rw(0x02000300)!=0x921f5a67)throw new AssertionError("missing completion");
  System.out.println("PASS Java detached F"+g.frames()+" 512 bytes plus mark");
 }
}
