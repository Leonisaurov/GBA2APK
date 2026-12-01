package com.gba2apk.game;

public final class GbfsEffectCatalogProbe {
    private static void missing(Runnable action){
        try{action.run();throw new AssertionError("untyped cart resource succeeded");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
    }
    private static Game at(int pc){
        Game g=new Game(new byte[0]);g.CPSR|=Game.CPSR_T;g.R[15]=pc;return g;
    }
    public static void main(String[] argv){
        int pc=Integer.parseInt(argv[0]), countPc=Integer.parseInt(argv[1]),payload=Integer.parseInt(argv[2]),
            marker=Integer.parseInt(argv[3]),count=Integer.parseInt(argv[4]);
        Game g=at(pc);g.R[0]=payload;g.R[1]=pc|1;
        if(Integer.parseInt(argv[5])!=0){
            missing(()->Program.run(g,pc|1));
            System.out.println("PASS out-of-range sound ID retains strict fallback");
            return;
        }
        if(Program.run(g,pc|1)==0||g.R[3]!=marker||g.R[6]!=payload||g.R[15]!=countPc-20||g.R[14]!=(pc+13)||(g.CPSR&Game.Z)==0)
            throw new AssertionError("marker branch changed");
        Game c=at(countPc);c.R[4]=c.R[6]=payload;
        if(Program.run(c,countPc|1)==0||c.R[3]!=count||c.R[4]!=payload+8||(c.CPSR&Game.Z)!=0)
            throw new AssertionError("count had wrong value or CFG");
        Game n=at(pc);n.R[0]=payload;n.R[1]=(pc+2)|1;missing(()->Program.run(n,pc|1));
        Game k=at(countPc);k.R[6]=payload;k.R[4]=payload+4;missing(()->Program.run(k,countPc|1));
        missing(()->g.rw(payload));missing(()->g.rw(payload+8));
        System.out.println("PASS exact marker branch/count and no global contents or wrong-link fallback");
    }
}
