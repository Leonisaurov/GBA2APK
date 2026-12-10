package com.gba2apk.game;

public final class CrtPartialProbe {
    public static void main(String[] args){
        int dst=Integer.parseInt(args[0]),tableAfter=Integer.parseInt(args[1]),initial=0x55118877;
        Game g=new Game(new byte[0]);
        for(int off=0;off<0x50;off+=4)g.ww(dst+off,initial);
        try{g.stepFrame(700000);throw new AssertionError("opaque copy should stop");}
        catch(IllegalStateException e){
            if(!e.getMessage().contains("copia CRT no traducida: fuente"))throw e;
        }
        for(int off=0;off<0x50;off+=4)
            if(g.rw(dst+off)!=(off<16?0x33bbccdd:initial))
                throw new AssertionError("the unresolved copy or a later row wrote at "+off);
        if(g.R[4]!=tableAfter||g.R[1]!=dst+0x20||g.R[2]!=0x84000004)
            throw new AssertionError("startup did not preserve the failing row's parameters and writeback");
        System.out.println("PASS a mixed startup executes recognized rows and stops without copying unknown bytes");
    }
}
