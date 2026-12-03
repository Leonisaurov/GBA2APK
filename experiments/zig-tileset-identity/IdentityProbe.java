package com.gba2apk.game;
public final class IdentityProbe {
    static final int F=0x080002c0, TARGET=0x08000700, MANAGER=0x03007fc0;
    static void yes(boolean x,String s){if(!x)throw new AssertionError(s);}
    static final class Reached extends RuntimeException {}
    static void run(Game g) {g.stepLogicFrame(3000);throw new AssertionError("unexpected F1");}
    public static void main(String[] argv){
        for(boolean same:new boolean[]{true,false}){
            Game g=new Game(new byte[0]);
            g.ww(MANAGER,same?TARGET:TARGET+0x40);g.wb(MANAGER+16,1);
            int[] seen={0};
            g.blockObserver=k->{
                if(k==((F+0xf8)|1)||k==((F+0x392)|1)){
                    seen[0]=k;
                    yes(g.rw(g.R[13]+80)==TARGET,"canonical identity unavailable");
                    throw new Reached();
                }
            };
            try{run(g);}catch(Reached x){}
            yes(seen[0]==((F+(same?0x392:0xf8))|1),"wrong identity equality branch "+Integer.toHexString(seen[0]));
            g.blockObserver=null;g.R[3]=TARGET;g.R[15]=0x08000200;
            try{run(g);}catch(IllegalStateException e){
                yes(e.getMessage().contains("lectura de cartucho no traducida: 0x8000708"),
                    "identity target not strictly guarded "+e.getMessage());
            }
        }
        System.out.println("PASS real CBB comparison equal/distinct, canonical identity but exact target+8 still denied");
    }
}
