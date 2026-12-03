package com.gba2apk.game;
public final class Probe {
    private static final int DST=0x05000200;
    private static int seed;
    private static void yes(boolean b,String s){if(!b)throw new AssertionError(s);}
    private static final class Done extends RuntimeException {}
    private static int color(int n){return (seed+n*283)&0x7fff;}
    private static Game game(){Game g=new Game(new byte[0]);g.wh(DST-2,0x1234);g.wh(DST+512,0x5678);return g;}
    private static void run(Game g){g.stepLogicFrame(20000);throw new AssertionError("expected probe stop");}
    private static void deny(Game g){try{run(g);}catch(IllegalStateException e){yes(e.getMessage().contains("unproved OBJ palette edge"),e.toString());return;}}
    public static void main(String[] argv){
        final int own=0x08000000+Integer.decode(argv[0]),H=own+8,SRC=0x08000000+Integer.decode(argv[1]);
        seed=Integer.decode(argv[2]);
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
        g.blockObserver=null;g.R[15]=own+0x20;
        deny(g);
        Game foreign=game();foreign.CPSR|=32;foreign.R[15]=own+0x20;
        foreign.blockObserver=k->{if(k==(H|1))yes(foreign.R[0]==256&&foreign.R[1]==SRC&&foreign.R[2]==DST,"recreated exact tuple");};
        deny(foreign);yes(foreign.rh(DST)==0,"foreign made a store");
        Game ime=game();ime.wh(0x04000208,1); // No pending IRQ; IME alone excludes this contract.
        deny(ime);yes(ime.rh(DST)==0,"IME-on made a store");
        Game mid=game();int[] observed={0};
        mid.blockObserver=k->{if(k==(H|1)&&observed[0]++==2)mid.wh(0x04000208,1);};
        deny(mid);
        yes(mid.rh(DST)!=0&&mid.rh(DST+4)!=0&&mid.rh(DST+6)==0,"IME revoked next dispatch");
        System.out.println("PASS structural typed RGB555 AOT "+Integer.toHexString(own)+" all 256 lanes, exact-tuple alien and IME-on entry/mid-loop denied");
    }
}
