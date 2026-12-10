package com.gba2apk.game;
import java.util.Arrays;
public final class Width2Probe {
  public static void main(String[] args) {
    if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
    int m=Integer.parseInt(args[0]);
    Game g=new Game(new byte[0]);
    try {
      g.stepLogicFrame(300000);
      if(m!=0) throw new AssertionError("unexpected completion "+g.rw(0x02000000));
      int[] want={41,77,109,203,240,240,77,203},got=new int[8];
      for(int i=0;i<got.length;i++)got[i]=g.rw(0x02000000+4*i);
      if(!Arrays.equals(got,want)||g.rw(0x02000100)!=0x13572468)
         throw new AssertionError("wrong values "+Arrays.toString(got));
      System.out.println("Java detached "+Arrays.toString(got));
    }catch(IllegalStateException ex){
      if(m==0)throw ex;
      String text=ex.getMessage();
      String expected=m==2?"bloque sin traducir":"lectura de cartucho no traducida";
      if(!text.contains(expected))throw ex;
      if(g.rw(0x02000100)!=0)throw new AssertionError("unexpected marker");
      System.out.println("Java rejected "+m+" "+text);
    }
  }
}
