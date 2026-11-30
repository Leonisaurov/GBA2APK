package com.gba2apk.game;

public final class AudioSequenceTemplateProbe {
    private static void rejects(Runnable probe){
        try {probe.run();}catch(IllegalStateException e){
            if(e.getMessage().contains("cartucho no traducida"))return;
            throw e;
        }
        throw new AssertionError("lectura sin prueba");
    }
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("necesita salida sin ROM");
        int[] v=new int[args.length];
        for(int i=0;i<v.length;i++)v[i]=Integer.parseInt(args[i]);
        int dst=v[3],src=v[4];
        Game g=new Game(new byte[0]);g.ww(v[0],v[1]);g.ww(v[1],v[2]);
        g.ww(dst-4,0x12345678);g.ww(dst+52,0x23456789);
        g.stepFrame(700000);
        if(g.R[7]!=0x61)throw new AssertionError("no retornó la copia");
        for(int i=0;i<13;i++)
            if(g.rw(dst+4*i)!=v[i+5])throw new AssertionError("campo "+i+" incorrecto");
        if(g.rw(dst-4)!=0x12345678||g.rw(dst+52)!=0x23456789)
            throw new AssertionError("escribió fuera de destino");
        rejects(()->g.rw(src));
        rejects(()->NativeAudioSequenceTemplate.load0(g,src,dst+4,52,0));
        rejects(()->NativeAudioSequenceTemplate.load0(g,src,dst,52,1));
        rejects(()->NativeAudioSequenceTemplate.load0(g,src+16,dst,52,0));
        rejects(()->NativeAudioSequenceTemplate.load0(g,src+52,dst,4,4));
        System.out.println("PASS reconstructed ROM-free sequence, exact layout and call guards");
    }
}
