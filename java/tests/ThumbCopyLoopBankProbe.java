package com.gba2apk.game;

public final class ThumbCopyLoopBankProbe {
    private static void rejects(Runnable code,String kind){
        try{code.run();}catch(IllegalStateException e){
            if(e.getMessage().contains(kind))return;
            throw e;
        }
        throw new AssertionError("se aceptó acceso no preparado");
    }
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("necesita salida sin ROM");
        int[] v=new int[args.length];
        for(int i=0;i<v.length;i++)v[i]=Integer.parseInt(args[i]);
        Game g=new Game(new byte[0]);
        int dest=v[0],from=v[8],to=v[9],n=v[10];
        g.ww(v[1]+4,0x08000260);g.ww(v[1]+36,v[2]);g.ww(v[5],v[2]+16);
        g.ww(v[6],from);g.ww(v[7],to);
        for(int i=0;i<n;i++)g.wb(from+i,17+3*i);
        g.wb(to+n,0xfe);
        g.ww(dest-4,0x12345678);g.ww(dest+48,0x76543210);
        rejects(()->g.requireStartupCode(dest,2),"todavía no preparada");
        g.stepFrame(700000);
        if(g.R[10]!=v[4]||g.rw(v[2])!=v[3]||g.R[7]!=0x74||
            g.rw(v[6])!=from+n||g.rw(v[7])!=to+n)
            throw new AssertionError("la copia ARM o Thumb no ejecutó correctamente");
        for(int i=0;i<n;i++)if(g.rb(to+i)!=17+3*i)throw new AssertionError("salida de copia "+i);
        if(g.rb(to+n)!=0xfe||g.rw(dest-4)!=0x12345678||g.rw(dest+48)!=0x76543210)
            throw new AssertionError("escritura fuera de destino");
        rejects(()->g.rb(dest),"IWRAM no convertido");
        rejects(()->g.rb(v[12]),"cartucho no traducida");
        rejects(()->g.requireStartupCode(dest+46,2),"todavía no preparada");
        Game probe=new Game(new byte[0]);
        int[] r=probe.R;r[0]=0xffff;r[1]=v[12]|1;r[2]=v[11];r[3]=23;r[4]=dest;r[5]=v[12];r[6]=0xffff;
        probe.ww(r[2],dest+4-v[13]);
        if(NativeThumbCopyLoopBank.copy0(probe))throw new AssertionError("puntero ancla no validado");
        probe.ww(r[2],dest-v[13]);r[3]=22;
        if(NativeThumbCopyLoopBank.copy0(probe))throw new AssertionError("cursor parcial");
        r[3]=23;probe.CPSR=0xf000003f;
        if(!NativeThumbCopyLoopBank.copy0(probe)||r[0]!=0xffff0000||r[3]!=0xffff||
            r[4]!=dest+48||r[5]!=v[12]+48||r[15]!=v[14]||probe.CPSR!=0x6000003f)
            throw new AssertionError("estado final del bucle incorrecto");
        System.out.println("PASS Thumb IWRAM installation, callable closure and exact loop state");
    }
}
