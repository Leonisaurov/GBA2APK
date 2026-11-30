package com.gba2apk.game;

public final class DirectSoundTableProbe {
    private static void rejects(Runnable r){
        try {r.run();} catch(IllegalStateException ok){
            if(ok.getMessage().contains("cartucho no traducida"))return;
            throw ok;
        }
        throw new AssertionError("lectura fuera del alcance");
    }
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("necesita salida sin ROM");
        int[] t=new int[args.length];
        for(int i=0;i<t.length;i++)t[i]=Integer.parseInt(args[i]);
        Game g=new Game(new byte[0]);
        g.stepFrame(700000);
        if(g.R[7]!=0x7b||g.rw(t[0]+16)!=t[1]||
            g.rw(t[0]+32)!=t[2]||g.rw(t[0]+36)!=t[3])
            throw new AssertionError("periodo/nota/ruido: "+g.rw(t[0]+16)+" / "+g.rw(t[0]+32)+" / "+g.rw(t[0]+36));
        rejects(()->g.rh(t[4]));
        rejects(()->NativeDirectSoundTables.period0(g,t[4]+1,0));
        rejects(()->NativeDirectSoundTables.coeff0(g,t[5]+24,12));
        rejects(()->NativeDirectSoundTables.noise0(g,t[6]+60,60));
        rejects(()->NativeDirectSoundTables.note0(g,t[7]+132,132));
        System.out.println("PASS ROM-free mixer period, signed note interpolation, noise and guard");
    }
}
