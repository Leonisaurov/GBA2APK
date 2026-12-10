package com.gba2apk.game;

import java.lang.reflect.Method;
import java.util.Arrays;

public final class FixedPcmClockProbe{
 static final int IO=0x04000000;
 static short[] pcm(int opt,int route,boolean split,int bias,int a,int b,boolean tone)throws Exception{
  Game g=new Game(new byte[0]);if(opt>=0)g.enableExperimentalFixedPcm(opt==1);
  g.wh(IO+0x84,0x80);g.wh(IO+0x88,bias);g.wh(IO+0x82,route|0x0c|(split?0x4000:0));
  if(tone){g.wh(IO+0x80,0x1177);g.wh(IO+0x62,0xf080);g.wh(IO+0x64,0x8000|1750);}
  g.ww(IO+0xa0,(a&255)*0x01010101);g.ww(IO+0xa4,(b&255)*0x01010101);
  g.wh(IO+0x100,65536-512);g.wh(IO+0x104,65536-1024);g.wh(IO+0x102,0x80);g.wh(IO+0x106,0x80);
  Method advance=Game.class.getDeclaredMethod("advance",int.class);advance.setAccessible(true);
  advance.invoke(g,tone?4096:1024);short[] out=new short[12];return Arrays.copyOf(out,g.drainAudio(out));
 }
 static void eq(short[] got,int... expected){
  if(got.length!=expected.length)throw new AssertionError(Arrays.toString(got));
  for(int i=0;i<got.length;i++)if(got[i]!=expected[i])throw new AssertionError(Arrays.toString(got));
 }
 public static void main(String[] args)throws Exception{
  // Legacy direct clamp + prior optional fixed route remain unchanged unless the new mode is selected.
  eq(pcm(-1,0x3300,false,0x3f0,4,8,false),480,480);
  eq(pcm(0,0x3300,false,0x3f0,4,8,false),1536,1536);
  eq(pcm(1,0x3300,false,0x3f0,4,8,false),480,480);
  eq(pcm(1,0x3300,true,0x3f0,4,8,false),480,480);
  // Exact DAC limits, both channels aligned with each polarity.
  eq(pcm(1,0x3300,false,0x200,127,127,false),16352,16352);
  eq(pcm(1,0x3300,false,0x200,-128,-128,false),-16384,-16384);
  eq(pcm(1,0x3300,false,0x3f0,-128,-128,false),-32256,-32256);
  eq(pcm(1,0x3300,false,0x010,-128,-128,false),-512,-512);
  // Left A clips to +480, right B remains -1024; average is -272, not post-sum clamp.
  eq(pcm(1,0x1200,false,0x3f0,4,-8,false),-272,-272);
  eq(pcm(1,0x1200,true,0x3f0,4,-8,false),240,-272);
  eq(pcm(1,0x1200,false,0x200,4,-8,false),-256,-256);
  // Any active PSG voice leaves existing mixed rendering unchanged.
  short[] old=pcm(0,0x1200,true,0x3f0,4,-8,true);
  short[] active=pcm(1,0x1200,true,0x3f0,4,-8,true);
  if(old.length!=8||!Arrays.equals(old,active)||old[0]==240||old[1]==-272)
      throw new AssertionError("PSG negative is not a real active, preserved voice: "+Arrays.toString(old));
  System.out.println("PASS PSG-silent opt-in: DAC positive/negative ceilings, split LR fold and active-PSG denial");
 }
}
