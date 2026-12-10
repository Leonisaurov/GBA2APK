package com.gba2apk.game;
public final class Probe {
 public static void main(String[] args){
  Game g=new Game(new byte[0]);int[] reads={0,0}; short[] buf=new short[4096];int peak=0;
  g.wordObserver=(read,a,v)->{if(!read)return;if(a>=0x03001000&&a<0x03001100)reads[0]++;if(a>=0x03001200&&a<0x03001300)reads[1]++;};
  for(int f=0;f<4;f++){g.stepLogicFrame(300000);int n=g.drainAudio(buf);for(int i=0;i<n;i++)peak=Math.max(peak,Math.abs(buf[i]));}
  if(g.rw(0x02000614)!=0x7c592ab1)throw new AssertionError("missed end marker");
  System.out.printf("cycles=%d pos=%d/%d reads=%d/%d IF=%04x peak=%d%n",g.rw(0x02000604),g.dmaSrc[1]==0?0:g.dmaSrc[1]-0x03001000,g.dmaSrc[2]==0?0:g.dmaSrc[2]-0x03001200,reads[0],reads[1],g.rw(0x02000618),peak);
 }
}
