package com.gba2apk.game;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.io.OutputStream;
public final class Probe {
 public static void main(String[] arg)throws Exception{
  Game g=new Game(new byte[0]);g.enableExperimentalFixedPcm(arg[1].equals("project"));
  if(arg.length==3)g.wh(0x04000088,Integer.parseInt(arg[2],16));
  short[] pcm=new short[1024];
  try(OutputStream out=Files.newOutputStream(Paths.get(arg[0]))){
   for(int f=0;f<18;f++){
    g.stepLogicFrame(700000);
    if(g.audioRate()!=32768)throw new AssertionError("changed host clock");
    int n=g.drainAudio(pcm);
    if(n<548||n>549)throw new AssertionError("wrong cadence "+n);
    for(int i=0;i<n;i++){out.write(pcm[i]);out.write(pcm[i]>>>8);}
   }
  }
 }
}
