package com.gba2apk.game;

public final class DmaArmBankProbe {
    private static void rejects(Runnable probe,String contains){
        try{probe.run();}catch(IllegalStateException valid){
            if(valid.getMessage().contains(contains))return;
            throw valid;
        }
        throw new AssertionError("se aceptó acceso no traducido");
    }
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("necesita salida sin ROM");
        int[] v=new int[args.length];
        for(int i=0;i<v.length;i++)v[i]=Integer.parseInt(args[i]);
        Game g=new Game(new byte[0]);
        final int dst=v[0],bytes=v[1],src=v[2],anchor=v[3],msg=v[4];
        g.ww(anchor+4,0x08000260);g.ww(anchor+36,msg);g.ww(v[7],msg+16);
        rejects(()->g.requireStartupCode(dst,4),"todavía no preparada");
        g.ww(dst-4,0x12345678);g.ww(dst+bytes,0x87654321);
        g.stepFrame(700000);
        if(g.R[10]!=v[6]||g.R[7]!=0x73||g.rw(msg)!=v[5]||
            g.rw(dst+v[10])!=anchor||g.rw(dst+v[11])!=v[5])
            throw new AssertionError("banco o llamada indirecta incorrecta");
        if(g.rw(dst-4)!=0x12345678||g.rw(dst+bytes)!=0x87654321||
            g.dmaSrc[3]!=src+bytes||g.dmaDst[3]!=dst+bytes||
            g.dmaCountLatch(3)!=(v[9]&0xffff)||g.rw(0x040000dc)!=(v[9]&0x7fff0000))throw new AssertionError("efecto DMA incorrecto");
        rejects(()->g.rw(dst),"IWRAM no convertido");
        rejects(()->g.rw(src),"cartucho no traducida");
        g.requireStartupCode(dst,4);g.wh(dst,0xffff);
        rejects(()->g.requireStartupCode(dst,4),"todavía no preparada");
        Game bad=new Game(new byte[0]);bad.R[0]=v[9];bad.R[1]=0x040000d4;bad.R[2]=dst;
        bad.ww(0x040000d4,src);bad.ww(0x040000d8,dst);
        if(NativeDmaArmBank.write0(bad))throw new AssertionError("LR extraño");
        bad.R[14]=v[8];bad.ww(0x040000d8,dst+4);
        if(NativeDmaArmBank.write0(bad))throw new AssertionError("DMA mal dirigido");
        System.out.println("PASS translated DMA3, relocated ARM and guarded indirect ARM dispatch");
    }
}
