package com.gba2apk.game;

public final class CrtIrqRootProbe {
    public static void main(String[] args){
        Game g=new Game(new byte[0]);
        g.stepFrame(700000);
        if(g.rw(0x03007ffc)!=Integer.parseInt(args[0])||g.rw(0x02000030)!=0)
            throw new AssertionError("incorrect IRQ vector initialization");
        g.wh(0x04000200,0x1000);g.wh(0x04000208,1);
        g.wh(0x04000132,0xc001);g.keys(1);
        g.stepFrame(700000);
        if(g.rw(0x02000030)!=1||(g.rh(0x04000202)&0x1000)!=0)
            throw new AssertionError("IRQ did not execute the translated RAM handler");
        g.stepFrame(700000);
        if(g.rw(0x02000030)!=1)throw new AssertionError("unrequested IRQ");
        int pointer=Integer.parseInt(args[1]);
        if(pointer!=0){
            g.keys(0);
            g.ww(pointer,0x08000180);
            g.keys(1);
            try{g.stepFrame(700000);throw new AssertionError("changed call pointer was dispatched");}
            catch(IllegalStateException e){if(!e.getMessage().contains("destino de llamada RAM no comprobado"))throw e;}
        }
        System.out.println("PASS translated RAM IRQ registered by a Thumb installer is called and acknowledges IF");
    }
}
