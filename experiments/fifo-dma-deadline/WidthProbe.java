package com.gba2apk.game;
final class WidthProbe {
 public static void main(String[] args) throws Exception {
  if (!Program.NO_CARTRIDGE) throw new AssertionError("cart");
  Game g=new Game(new byte[0]);
  int[] reads={0};
  g.wordObserver=(read,a,v)->{if(read&&a>=0x03001000&&a<0x03001100)reads[0]++;};
  int peak=0; short[] audio=new short[65536];
  for(int i=0;i<4;i++){
   g.stepLogicFrame(300000);
   int n=g.drainAudio(audio);
   for(int j=0;j<n;j++)peak=Math.max(peak,Math.abs(audio[j]));
  }
  int advance=g.dmaSrc[1]-0x03001000;
  System.out.printf("%d %d %08x %d %d %d ",g.rw(0x02000600),g.rw(0x02000604),g.rw(0x02000614),advance,reads[0],peak);
  java.lang.reflect.Field hf=Game.class.getDeclaredField("afHead"), tf=Game.class.getDeclaredField("afTail"), qf=Game.class.getDeclaredField("soundFifo");
  hf.setAccessible(true);tf.setAccessible(true);qf.setAccessible(true);
  int head=((int[])hf.get(g))[0], tail=((int[])tf.get(g))[0], q[]=((int[][])qf.get(g))[0];
  java.lang.reflect.Field rf=Game.class.getDeclaredField("fifoRemaining"), sf=Game.class.getDeclaredField("fifoShift");
  rf.setAccessible(true);sf.setAccessible(true);
  System.out.printf("%d %d %08x ",head-tail,((int[])rf.get(g))[0],((int[])sf.get(g))[0]);
  for(int i=tail;i<head;i++) System.out.printf("%s%08x",i==tail?"":",",q[i&7]);
  System.out.println();
 }
}
