package com.gba2apk.game;
public final class TypedCrtProbe {
    private static final int BANK=0x03000cbc;
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("se esperaba traducción sin ROM");
        Game g=new Game(new byte[0]);
        for(int i=0;i<0xa0;i+=4)g.ww(BANK+i,-1);
        g.stepFrame(700000);
        int[] expect={22,4,23,5,24,2,25,3,26,4,26,0};
        for(int i=0;i<expect.length;i++)
            if(g.rw(BANK+0x20+4*i)!=expect[i])throw new AssertionError("parte "+i);
        if(g.rw(BANK+4)!=4||g.rw(BANK+8)!=4||g.rw(BANK+12)!=6||g.rw(BANK+0x54)!=0||
            g.rw(BANK+0x80)!=0||g.rw(BANK+0x9c)!=0||g.rw(BANK+0x70)!=-1)
            throw new AssertionError("cabecera o límites incorrectos");
        if(g.reg(4)!=0x080001f4||g.reg(0)!=0||g.reg(1)!=0||g.reg(2)!=0)
            throw new AssertionError("el terminador no conservó el avance de r4");
        g.R[0]=0x08002400;g.R[1]=BANK;g.R[2]=0x8400001c;g.R[4]=0x080001dc;
        g.R[2]^=1;
        try{NativeCrtData.copy0(g);throw new AssertionError("se aceptó un control alterado");}
        catch(IllegalStateException e){if(!e.getMessage().contains("transferencia CRT fuera"))throw e;}
        if(g.rw(BANK+0x20)!=22)throw new AssertionError("la escritura inválida alteró RAM");
        System.out.println("PASS banco CRT tipado: copia y relleno sin ROM; registros, límites y rechazo comprobados");
    }
}
