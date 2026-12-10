package com.gba2apk.game;
public final class Probe {
 public static void main(String[] args){
  Game g=new Game(new byte[0]);int[] reads={0,0};short[] buf=new short[4096];int peak=0;
  if(!args[0].equals("default"))g.enableExperimentalFifoOwnership();
  g.wordObserver=(read,a,v)->{if(!read)return;if(a>=0x03001000&&a<0x03001100)reads[0]++;if(a>=0x03001200&&a<0x03001300)reads[1]++;};
  try{
   for(int f=0;f<4;f++){g.stepLogicFrame(300000);int n=g.drainAudio(buf);for(int i=0;i<n;i++)peak=Math.max(peak,Math.abs(buf[i]));}
  }catch(IllegalStateException e){
   if(!args[0].equals("reject")||!e.getMessage().startsWith("experimental FIFO:"))throw e;
   if(reads[0]!=0||reads[1]!=0)throw new AssertionError("negative already moved DMA");
   if(g.rh(0x040000d2)!=Integer.parseInt(args[1],16)||g.rw(0x040000cc)!=Integer.parseInt(args[2],16))
       throw new AssertionError("rejected MMIO operation was not atomic");
   System.out.println("REJECT");return;
  }
  if(args[0].equals("reject"))throw new AssertionError("unsafe transition admitted");
  if(g.rw(0x02000614)!=0x7c592ab1)throw new AssertionError("missed guest marker");
  System.out.printf("%d %d %d %d %04x %d%n",g.dmaSrc[1]==0?0:g.dmaSrc[1]-0x03001000,g.dmaSrc[2]==0?0:g.dmaSrc[2]-0x03001200,reads[0],reads[1],g.rw(0x02000618),peak);
 }
}
