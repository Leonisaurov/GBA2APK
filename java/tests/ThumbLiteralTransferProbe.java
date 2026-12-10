package com.gba2apk.game;

public final class ThumbLiteralTransferProbe {
    public static void main(String[] args){
        boolean thumb=Boolean.parseBoolean(args[0]);
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("se requiere reconstrucción sin ROM");
        final int oldSp=g.R[13];
        g.stepFrame(700000);
        if(g.R[5]!=(thumb?0x4d:0x67)||(g.CPSR&32)!=(thumb?32:0)||g.R[13]!=oldSp)
            throw new AssertionError("salto, estado o pila incorrectos");
        if(thumb&&(g.R[7]!=0xa7||g.R[6]!=0x08000611))
            throw new AssertionError("el byte literal no conserva el valor ni el puntero");
    }
}
