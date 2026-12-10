package com.gba2apk.game;
public final class Probe {
  public static void main(String[] args) {
    if (!Program.NO_CARTRIDGE) throw new AssertionError("cart-backed Program");
    int worker = Integer.parseUnsignedInt(args[0],16)|1, marker=Integer.parseUnsignedInt(args[1],16)|1;
    Game g = new Game(new byte[0]);
    String mode=args[2];
    boolean[] hit=new boolean[2];
    g.blockObserver=key->{
       if(key==worker)hit[0]=true;
       if(key==marker) {
         if(!hit[0])throw new AssertionError("marker arrived before callback");
         hit[1]=true;
       }
    };
    try { g.stepFrame(700000); }
    catch(IllegalStateException e) {
       if(mode.equals("baseline")&&hit[0]&&!hit[1]&&e.getMessage().contains("bloque sin traducir PC="+Integer.toHexString(worker&~1))) {
          System.out.println("baseline stopped at exact uncompiled callback"); return;
       }
       if(mode.equals("negative")&&!hit[0]&&!hit[1]&&e.getMessage().contains("bloque sin traducir PC=0 modo=ARM")){
          System.out.println("owner-mismatch refused before callback"); return;
       }
       throw e;
    }
    if(!mode.equals("reserved")||!hit[0]||!hit[1]||g.frames()!=1||(g.CPSR&32)==0)
       throw new AssertionError("unexpected result "+mode+" "+g.frames());
    System.out.println("reserved callback retired and marker reached");
  }
}
