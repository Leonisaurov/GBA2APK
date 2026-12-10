package com.gba2apk.game;
public final class MmioRetirementProbe {
 public static void main(String[] args) throws Exception {
  if(!Program.NO_CARTRIDGE) throw new AssertionError("not detached");
  Game g=new Game(new byte[0]);
  int[] trace={-1,-1};int[] edges={0,0};
  g.wordObserver=(read,addr,val)->{
   if(read)return;
   if(trace[0]==-1 && addr==0x04000100 && (val&0x800000)!=0)trace[0]=g.cycle;
   if(trace[0]>=0&&trace[1]==-1 && addr==0x04000104)trace[1]=g.cycle;
  };
  if("retire".equals(args[0])) {
   // Test only the isolated emitted window: the experimental CPU does not
   // support the cartridge boot sequence or IRQ dispatch.
   g.R[15]=(int)Long.parseLong(args[1],16);
   g.R[0]=0x00800000;g.R[1]=0x04000100;g.R[3]=0x02000600;g.R[9]=((int)Long.parseLong(args[2],16))|1;
   java.lang.reflect.Method cp=Program.class.getDeclaredMethod("runCheckpoint",Game.class,CpuCheckpoint.class,CpuCheckpoint.Window.class); cp.setAccessible(true); g.enableExperimentalCpuCheckpoints((x,y,z)->{try{return (CpuCheckpoint.Result)cp.invoke(null,x,y,z);}catch(Exception e){throw new IllegalStateException(e);}});
  }
  for(int i=0;i<4;i++)g.stepLogicFrame(300000);
  System.out.printf("%08x %08x %08x %d %d%n",g.rw(0x02000600),g.rw(0x02000604),g.rw(0x02000608),trace[0],trace[1]);
 }
}
