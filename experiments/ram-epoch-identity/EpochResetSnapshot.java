package com.gba2apk.game;
import java.nio.file.*;
public final class EpochResetSnapshot {
 static class Stop extends RuntimeException {}
 static void denied(Game g,int k,String why) {
  g.R[15]=k&~1;g.CPSR=(g.CPSR&~32)|((k&1)<<5);
  try{Program.run(g,k);throw new AssertionError("unexpected dispatch");}
  catch(IllegalStateException e){if(!e.getMessage().contains(why))throw e;}
 }
 public static void main(String[] a)throws Exception {
  int v=Integer.parseInt(a[0]),dest=0x03002000;
  Game reset=EpochWitness.boot(v);
  reset.R[0]=2;reset.CPSR&=~32;reset.swi(0x10000,0);
  denied(reset,dest|1,"sin imagen válida");
  reset.CPSR&=~32;reset.R[15]=Program.ENTRY;
  for(int i=0;i<5;i++)reset.ww(0x02000000+4*i,0);
  reset.stepLogicFrame(300000);
  if(reset.rw(0x02000004)!=9||reset.rw(0x02000008)!=v||
      reset.rw(0x02000010)!=0x051c002a||reset.experimentalRamImage!=2)
    throw new AssertionError("reset re-entry without correct reinstall");
  System.out.println("PASS cold re-entry after IWRAM erase succeeds only after both exact reinstalls");
  Game first=new Game(new byte[0]);
  first.blockObserver=k->{if(k==(dest|1))throw new Stop();};
  try{first.stepLogicFrame(300000);throw new AssertionError();}catch(Stop ok){}
  if(first.experimentalRamImage!=1)throw new AssertionError("first would not install");
  Path file=Files.createTempFile("epoch-first",".state");
  try{
   Headless.checkpoint(first,file,true);
   Game fresh=new Game(new byte[0]);Headless.checkpoint(fresh,file,false);
   denied(fresh,dest|1,"sin imagen válida");
   Game stale=EpochWitness.boot(v);Headless.checkpoint(stale,file,false);
   if(stale.experimentalRamImage!=2)throw new AssertionError("unexpected restore domain");
   if(v==120){
    for(int steps=0;steps<5;steps++){
     int key=stale.R[15]|((stale.CPSR&32)>>>5);
     if(Program.run(stale,key)<=0)throw new AssertionError("stale bank did not run");
    }
    if(stale.R[0]!=118)throw new AssertionError("expected observed wrong image result");
    System.out.println("KNOWN LIMIT same-instance restore kept B: executes result 118 instead of 9");
   }else{
    denied(stale,dest|1,"modo o entrada");
    System.out.println("KNOWN LIMIT same-instance restore kept ARM B: refuses saved Thumb A");
   }
  }finally{Files.deleteIfExists(file);}
  System.out.println("PASS IWRAM erase revokes; fresh snapshot restore refuses unsaved identity");
 }
}
