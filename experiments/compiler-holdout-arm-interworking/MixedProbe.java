package com.gba2apk.game;
import java.nio.file.*;
public final class MixedProbe {
 public static void main(String[] a)throws Exception{
  Game g=new Game(Files.readAllBytes(Paths.get(a[0])));
  try{g.stepLogicFrame(300000);}catch(IllegalStateException e){
   if(a[1].equals("refuse")&&e.getMessage().contains("lectura de cartucho no traducida")){
     System.out.println("PASS refused: "+e.getMessage());return;
   }
   throw e;
  }
  if(a[1].equals("refuse")||g.rw(0x02000000)!=Integer.parseInt(a[1]))throw new AssertionError("marker "+g.rw(0x02000000));
  System.out.println("PASS JVM "+(Program.NO_CARTRIDGE?"detached":"attached")+" F"+g.frames()+" marker "+a[1]);
 }
}
