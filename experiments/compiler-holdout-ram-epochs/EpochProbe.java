package com.gba2apk.game;
public final class EpochProbe {
 public static void main(String[] args){
  if(!Program.NO_CARTRIDGE)throw new AssertionError("ROM retained");
  Game g=new Game(new byte[0]); final boolean refuse=args[0].equals("refuse");
  try{g.stepLogicFrame(300000);}
  catch(IllegalStateException ex){
    if(!refuse||!ex.getMessage().contains("lectura de cartucho no traducida: 0x8000180")||g.rw(0x02000004)!=0)throw ex;
    System.out.println("Observed before first bank ran: "+ex.getMessage());return;
  }
  if(refuse)throw new AssertionError("unexpected install success");
  int[] expect={0x77,9,Integer.parseInt(args[0]),0x77,0x051c002a};
  for(int i=0;i<expect.length;i++)if(g.rw(0x02000000+4*i)!=expect[i])throw new AssertionError("word "+i);
  System.out.printf("PASS detached F%d first=9 second=%d guards/completion match%n",g.frames(),expect[2]);
 }
}
