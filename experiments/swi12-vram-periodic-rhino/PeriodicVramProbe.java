package com.gba2apk.game;

public final class PeriodicVramProbe {
    static void require(boolean ok,String msg){if(!ok)throw new AssertionError(msg);}
    public static void main(String[] args){
        int n=Integer.parseInt(args[0]);
        int canonical=new int[]{0x06000000,0x06010040,0x06000060,0x06017ffc,0x06017ffc,0x06017ffc}[n];
        int alias=new int[]{0x06020000,0x06078040,0x06fe0060,0x0603fffc,0x06fffffc,0x06fffffc}[n];
        int next=n>=4?0x07000000:n==3?0x06000000:canonical+4;
        boolean admitted=n<Integer.parseInt(args[1]);
        require(Program.NO_CARTRIDGE,"detached only");
        Game g=new Game(new byte[0]);
        try{
            g.stepLogicFrame(700000);
            require(admitted,"typed periodic VRAM resource unexpectedly admitted");
        }catch(IllegalStateException refused){
            if(admitted||!refused.getMessage().contains("cartucho no traducida"))throw refused;
            require(g.rw(canonical)==0x66554433&&g.rw(next)==0xbbaa9988,"refusal mutated VRAM");
        }
        if(admitted){
            require(g.rw(0x02000414)==0x7c592ab1,"guest did not complete");
            require(g.rw(alias)==g.rw(canonical),"guest observed wrong VRAM storage");
            int i=0;
            for(int off:new int[]{0,4,8,12,16,20,0x3c,0x40,0x44,0x48})
                System.out.printf("%08x%s",g.rw(0x02000400+off),++i==10?"\n":" ");
            return;
        }
        // Prove an independent cause: Game's normal bus already translates
        // this very same periodic alias in both directions.
        require(g.rw(alias)==0x66554433,"reads disagree across mirror");
        int bias=n==0?0:2;
        g.wh(alias+bias,0x7bad);
        int expect=n==0?0x66557bad:0x7bad4433;
        require(g.rw(canonical)==expect&&g.rw(alias)==expect&&g.rw(next)==0xbbaa9988,
                "mirror halfword write or canary mismatch");
        System.out.println("PASS decoder refuses but stock Game mirrors halfword reads/writes");
    }
}
