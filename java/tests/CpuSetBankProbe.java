package com.gba2apk.game;

public final class CpuSetBankProbe {
    interface Step { void run(); }
    private static void reject(Step s,String text){
        try{s.run();}
        catch(IllegalStateException e){if(e.getMessage().contains(text))return;throw e;}
        throw new AssertionError("se esperaba rechazo: "+text);
    }
    public static void main(String[] args){
        int bank=Integer.parseInt(args[0]);Game g=new Game(new byte[0]);
        reject(()->g.requireStartupCode(bank,2),"todavía no preparada");
        Game unrelated=new Game(new byte[0]);unrelated.R[1]=bank;unrelated.R[14]=0x08000401;
        if(NativeCpuSetBank.copy0(unrelated))throw new AssertionError("se aceptó un llamador no probado");
        g.stepFrame(700000);
        if(args.length>1){
            boolean arm=args[1].equals("2");
            if(arm?g.pc()!=bank+20||(g.CPSR&32)!=0:
                g.pc()<bank+18||g.pc()>bank+22||(g.CPSR&32)==0||g.R[7]!=0x51)
                throw new AssertionError("el grafo cerrado no permaneció en el banco");
            reject(()->g.requireStartupCode(bank+4,2),"todavía no preparada");
            System.out.println("PASS la llamada sin retorno conserva el bucle y no traduce la palabra posterior");
            return;
        }
        if(g.R[7]!=0x49||g.R[0]!=0x02023456||(g.CPSR&32)==0)
            throw new AssertionError("la rutina trasladada no volvió al llamador Thumb");
        if(g.rw(bank+24)!=0x02023456)throw new AssertionError("literal PC perdido");
        reject(()->g.rb(bank),"IWRAM no convertido");
        reject(()->g.rb(bank+12),"IWRAM no convertido");
        g.requireStartupCode(bank,2);
        g.wh(bank,0x46c0);reject(()->g.requireStartupCode(bank,2),"todavía no preparada");
        System.out.println("PASS copia CpuSet, salto Thumb→ARM→Thumb y guardas de escritura");
    }
}
