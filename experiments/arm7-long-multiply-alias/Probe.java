package com.gba2apk.game;
public final class Probe {
 public static void main(String[] args){
   if(!Program.NO_CARTRIDGE)throw new AssertionError("disk");
   int n=Integer.parseInt(args[0]);
   Game g=new Game(new byte[0]);
   for(int i=0;i<2;i++)g.stepLogicFrame(300000);
   if(g.rw(0x02003000)!=0xd3a62519||g.rw(0x02003000+4*(n+1))!=0x74bc0f2e)
     throw new AssertionError("guest record incomplete");
   for(int i=1;i<=n;i++)System.out.printf("%08x%n",g.rw(0x02003000+i*4));
 }
}
