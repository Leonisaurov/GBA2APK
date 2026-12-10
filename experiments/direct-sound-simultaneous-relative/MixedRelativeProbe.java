package com.gba2apk.game;
import java.lang.reflect.Method;
class MixedRelativeProbe {
 static short[] mix(int bits,int a,int b,boolean psg)throws Exception {
   Game g=new Game(new byte[0]); g.wh(0x04000084,(short)0x80);
   g.wh(0x04000082,(short)(0x3300|bits|2));
   g.ww(0x040000a0,(a&255)*0x01010101);g.ww(0x040000a4,(b&255)*0x01010101);
   Method ov=Game.class.getDeclaredMethod("overflow",int.class);ov.setAccessible(true);ov.invoke(g,0);
   g.drainAudio(new short[2]);
   g.wh(0x04000080,(short)0x2277);
   g.wh(0x04000068,(short)(psg?0xf080:0x0080));g.wh(0x0400006c,(short)(0x8000|1750));
   Method av=Game.class.getDeclaredMethod("advanceSquare",int.class);av.setAccessible(true);av.invoke(g,512*384);
   short[] s=new short[384]; if(g.drainAudio(s)!=384)throw new AssertionError();
   return s;
 }
 public static void main(String[] args)throws Exception {
   short[] base=mix(12,20,-12,true),a=mix(8,20,-12,true),b=mix(4,20,-12,true),psg=mix(12,0,0,true);
   boolean toggled=false;
   for(int i=0;i<base.length;i++) {
      if(base[i]-a[i]!=1280 || base[i]-b[i]!=-768 || base[i]-psg[i]!=1024)throw new AssertionError("i="+i);
      toggled|=psg[i]!=psg[0];
   }
   if(!toggled)throw new AssertionError("PSG silent or constant");
   System.out.println("JVM: 384 samples; invariant residuals A=1280, B=-768, full mix minus live PSG=1024");
 }
}
