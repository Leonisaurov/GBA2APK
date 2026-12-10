package com.gba2apk.game;

public final class Probe {
    static final int DST=0x03001400,MIRROR=0x8000;
    static void check(boolean good){if(!good)throw new AssertionError("wrong stage");}
    static int key(Game g){return g.R[15]|((g.CPSR&Game.CPSR_T)!=0?1:0);}
    static void step(Game g,int pc){
        check(key(g)==pc&&Program.run(g,pc)>0);
    }
    static void rejects(Runnable action,String fragment){
        try{action.run();throw new AssertionError("guard did not reject "+fragment);}
        catch(IllegalStateException e){if(!e.getMessage().contains(fragment))throw e;}
    }
    static Game install(){
        Game g=new Game(new byte[0]);g.R[15]=Program.ENTRY;
        step(g,0x08000200);
        check(key(g)==DST+1&&g.dmaDst[3]==DST+16&&g.rh(0x040000de)==0x0400);
        return g;
    }
    static void bridge(Game g){
        step(g,DST+1);check(g.R[0]==DST+8);
        step(g,DST+3);check(key(g)==DST+8);
    }
    public static void main(String[] args){
        check(Program.NO_CARTRIDGE);
        Game blank=new Game(new byte[0]);
        rejects(()->Program.run(blank,DST+1),"todavía no preparada");
        rejects(()->Program.run(blank,DST+8),"todavía no preparada");
        Game clean=install();
        bridge(clean);step(clean,DST+8);step(clean,DST+12);step(clean,0x08000220);
        check(clean.R[6]==0x39&&clean.R[7]==0x63);
        rejects(()->clean.rw(0x08000620),"cartucho no traducida");

        Game literal=install();
        literal.ww(DST+MIRROR+4,DST+MIRROR+8);
        step(literal,DST+1);
        check(literal.R[0]==DST+MIRROR+8);
        rejects(()->step(literal,DST+3),"destino de llamada RAM no comprobado");
        check(key(literal)==DST+3);

        Game arm=install();
        arm.wh(DST+MIRROR+8,0x6039); // same value as the translated ARM low halfword
        bridge(arm);
        rejects(()->step(arm,DST+8),"todavía no preparada");

        Game thumb=install();
        thumb.wh(DST+MIRROR,0x4800); // same value as the original Thumb LDR
        rejects(()->step(thumb,DST+1),"todavía no preparada");
        thumb.requireStartupCode(DST+8,4);
        System.out.println("PASS DMA3 live Thumb-to-ARM interworking: preinstall mode guards, literal alias rejection and distinct same-value alias invalidation");
    }
}
