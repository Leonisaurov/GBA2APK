package com.gba2apk.game;
public final class Probe {
    private static final int OWN=0x08000140,H=0x08000148,SRC=0x08000600,DST=0x05000200;
    private static void yes(boolean b,String s){if(!b)throw new AssertionError(s);}
    private static final class Done extends RuntimeException {}
    private static int color(int n){return (73+n*283)&0x7fff;}
    private static Game game(){Game g=new Game(new byte[0]);g.wh(DST-2,0x1234);g.wh(DST+512,0x5678);return g;}
    private static void run(Game g){g.stepLogicFrame(20000);throw new AssertionError("expected probe stop");}
    private static void deny(Game g){try{run(g);}catch(IllegalStateException e){yes(e.getMessage().contains("unproved OBJ palette edge"),e.toString());return;}}
    public static void main(String[] argv){
        yes(Program.NO_CARTRIDGE,"expected no cartridge");
        Game g=game();
        int[] headers={0};
        g.blockObserver=k->{if(k==(H|1))headers[0]++;if(k==((H+12)|1))throw new Done();};
        try{run(g);}catch(Done stop){}
        yes(headers[0]>=255,"did not repeatedly dispatch AOT loop");
        for(int i=0;i<256;i++)yes(g.rh(DST+2*i)==color(i),"lane "+i);
        yes(g.rh(DST-2)==0x1234&&g.rh(DST+512)==0x5678,"canaries");
        try{g.rh(SRC);throw new AssertionError("generic ROM accessible");}
        catch(IllegalStateException denied){yes(denied.getMessage().contains("lectura de cartucho no traducida"),"unexpected denial");}
        // Re-enter after the actual fallthrough, pointing at the exact foreign
        // instructions that establish a valid tuple and branch to the load.
        g.blockObserver=null;g.R[15]=0x08000160;
        deny(g);
        Game foreign=game();foreign.CPSR|=32;foreign.R[15]=0x08000160;
        foreign.blockObserver=k->{if(k==(H|1))yes(foreign.R[0]==256&&foreign.R[1]==SRC&&foreign.R[2]==DST,"recreated exact tuple");};
        deny(foreign);yes(foreign.rh(DST)==0,"foreign made a store");
        Game irq=game();int[] count={0},seen={0};irq.ww(0x03007ffc,0x080001a0);
        irq.wh(0x04000200,1);irq.wh(0x04000208,1);
        irq.blockObserver=k->{
            if(k==(H|1)&&count[0]++==1)irq.io[0x202]=1;
            if(k==0x080001a0)seen[0]++;
        };
        deny(irq);
        yes(seen[0]==1,"real Game IRQ did not run");
        yes(irq.rh(DST)==color(0)&&irq.rh(DST+2)==color(1)&&irq.rh(DST+4)==color(2)&&irq.rh(DST+6)==0,"unexpected IRQ store boundary");
        System.out.println("PASS generated Thumb stores and 256 lanes, foreign exact tuple denied, actual IRQ return and exit denied");
    }
}
