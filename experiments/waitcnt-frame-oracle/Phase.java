package com.gba2apk.game;
public class Phase {
 public static void main(String[]a){
  Game g=new Game(new byte[0]);
  for(int i=0;i<2;i++){
   g.stepLogicFrame(900000);
   System.out.printf("F%d blocks=%d VCOUNT=%d marker=%08x start=%d end=%d\n", g.frames(),g.blocks(),g.rh(0x04000006),g.rw(0x02000300),g.rh(0x02000304),g.rh(0x02000306));
  }
 }
}
