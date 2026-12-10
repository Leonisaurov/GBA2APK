package com.gba2apk.game;
public final class TypedCrtForwarderProbe {
    private static void rejects(Runnable op,String reason){
        try{op.run();throw new AssertionError("se aceptó "+reason);}
        catch(IllegalStateException e){if(!e.getMessage().contains(reason))throw e;}
    }
    public static void main(String[] args){
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("se esperaba código sin ROM");
        rejects(()->g.requireTypedCrtCode(0x03000680,2),"todavía no preparado");
        g.stepFrame(700000);
        if(g.rw(0x02000004)!=1||g.rw(0x02000008)!=7||g.reg(12)!=0x08000601||
            g.reg(14)!=0x08000220)
            throw new AssertionError(String.format("retorno=%08x resultado=%08x",g.reg(14),g.rw(0x02000008)));
        if(g.rw(0x0300068c)!=0x08000601)throw new AssertionError("literal no instalado");
        rejects(()->g.rw(0x03000680),"opcode CRT traducido");
        rejects(()->g.ww(0x0300068c,0x08000611),"reescritura de puente");
        if(g.rw(0x0300068c)!=0x08000601)throw new AssertionError("la escritura inválida alteró el destino");
        g.R[0]=2;g.swi(0x00010000,0);
        rejects(()->g.requireTypedCrtCode(0x03000680,2),"todavía no preparado");
        System.out.println("PASS CRT sin ROM: Thumb→ARM→Thumb, retorno y literal bloqueado");
    }
}
