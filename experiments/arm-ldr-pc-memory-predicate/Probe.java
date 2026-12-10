package com.gba2apk.game;
public final class Probe {
 public static void main(String[] args) {
   if(!Program.NO_CARTRIDGE)throw new AssertionError("cart");
   Game g=new Game(new byte[0]);
   final int source=Integer.decode(args[0]);
   int[] refs={0};
   g.wordObserver=(read,a,v)->{if(read&&a==source)refs[0]++;};
   try {
      for(int i=0;i<2;i++)g.stepLogicFrame(300000);
      if(g.rw(0x02003000)!=0x91afd642||g.rw(0x02003010)!=0xc97b10e3)
         throw new AssertionError("incomplete output");
      System.out.printf("complete %08x %08x %08x %d%n",g.rw(0x02003004),g.rw(0x02003008),g.rw(0x0200300c),refs[0]);
   } catch(IllegalStateException e) {
      System.out.printf("stop %08x %08x %d %s%n",g.R[4],g.CPSR,refs[0],e.getMessage());
   }
 }
}
