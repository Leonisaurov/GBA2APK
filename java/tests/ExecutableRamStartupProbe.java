package com.gba2apk.game;

public final class ExecutableRamStartupProbe {
    private static void require(boolean ok,String why){if(!ok)throw new AssertionError(why);}
    private static void reject(Runnable fn,String what){
        try{fn.run();}catch(IllegalStateException e){if(e.getMessage().contains(what))return;throw e;}
        throw new AssertionError("unexpectedly accepted: "+what);
    }
    public static void main(String... a){
        int addr=Integer.parseInt(a[0]),arm=Integer.parseInt(a[1]),thumb=Integer.parseInt(a[2]),value=Integer.parseInt(a[3]);
        boolean ext=addr<0x03000000;
        String ram=ext?"EWRAM":"IWRAM";
        Game g=new Game(new byte[0]);
        require(Program.NO_CARTRIDGE,"detached runtime required");
        reject(()->Program.run(g,addr),"rutina "+ram+" todavía no preparada");
        reject(()->Program.run(g,addr+33),"rutina "+ram+" todavía no preparada");
        g.ww(addr-4,0x12345678);g.ww(addr+64,0x89abcdef);
        g.stepFrame(700000);
        require(g.R[5]==arm&&g.R[7]==thumb&&g.R[6]==value,"ABI mode crossing failed");
        require(g.rw(addr+16)==value&&g.rw(addr-4)==0x12345678&&g.rw(addr+64)==0x89abcdef,"literal or bounds");
        reject(()->g.rw(addr),"dato "+ram+" no convertido");
        reject(()->g.rw(addr+20),"dato "+ram+" no convertido");
        g.ww(addr+16,0x7879);
        require(g.rw(addr+16)==0x7879,"typed data became immutable");
        g.requireStartupCode(addr,12);
        g.wb(addr+(ext?0x40000:0x8000),0xff);
        reject(()->Program.run(g,addr),"rutina "+ram+" todavía no preparada");
        g.requireStartupCode(addr+32,10);
        g.CPSR&=~Game.CPSR_T;g.R[0]=ext?1:2;g.swi(0x10000,0x08000400);
        reject(()->Program.run(g,addr+33),"rutina "+ram+" todavía no preparada");
        System.out.println("PASS "+ram+" installed ARM/Thumb blocks and typed literals; guarded before installation, after overwrite and after reset");
    }
}
