package com.gba2apk.game;

public final class IrqBootstrapProbe {
    public static void main(String[] args){
        int destination=Integer.parseInt(args[0]),table=Integer.parseInt(args[1]),state=Integer.parseInt(args[2]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("la prueba requiere no-cartridge");
        Game g=new Game(new byte[0]);
        g.stepFrame(700000);
        if(g.R[7]!=0x47||g.rw(0x03007ffc)!=destination||g.rw(destination+72)!=table||g.rw(destination+76)!=state)
            throw new AssertionError("vector o literales IRQ incorrectos");
        for(int i=0;i<14;i++)if(g.rw(table+4*i)!=0x08000341)throw new AssertionError("callback IRQ "+i);
        g.requireStartupCode(destination,72);
        try{
            g.rw(destination);
            throw new AssertionError("los bytes de código ARM no deben estar disponibles como datos");
        }catch(IllegalStateException e){
            if(!e.getMessage().contains("IWRAM"))throw e;
        }
        System.out.println("PASS DMA3 instala el vector y los datos tipados sin bytes de código");
    }
}
