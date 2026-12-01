package com.gba2apk.game;

public final class ThumbCallbackCatalogProbe {
    private static void fails(Runnable action){
        try{action.run();}catch(IllegalStateException ok){
            if(ok.getMessage().contains("cartucho no traducida"))return;
            throw ok;
        }
        throw new AssertionError("lectura de cartucho fuera del alcance");
    }
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("necesita salida sin ROM");
        Game g=new Game(new byte[0]);
        int base=Integer.parseInt(args[0]),dest=Integer.parseInt(args[1]),size=args.length-14;
        g.ww(dest-4,0x11223344);
        g.ww(dest+4*size,0x55667788);
        g.stepFrame(700000);
        if(g.R[7]!=0x6a)throw new AssertionError("no entró al primer callback traducido");
        for(int i=0;i<size;i++){
            int expected=Integer.parseInt(args[i+2]);
            if(g.rw(dest+4*i)!=expected)throw new AssertionError("campo "+i);
        }
        if(g.rw(dest-4)!=0x11223344||g.rw(dest+4*size)!=0x55667788)
            throw new AssertionError("el bucle escribió fuera de su destino");
        fails(()->g.rw(base));
        fails(()->NativeThumbCallbacks.read0(g,base+4,size));
        fails(()->NativeThumbCallbacks.read0(g,base+1,size));
        fails(()->NativeThumbCallbacks.read0(g,base,size-1));
        fails(()->NativeThumbCallbacks.read0(g,base+4*size,0));
        g.CPSR|=Game.CPSR_T;
        for(int i=args.length-12;i<args.length-6;i+=2){
            int target=Integer.parseInt(args[i]);
            g.R[14]=0x08000221;g.R[15]=target&~1;
            if(Program.run(g,target)==0||g.R[7]!=Integer.parseInt(args[i+1]))
                throw new AssertionError("callback publicado sin traducir");
        }
        int methods=Integer.parseInt(args[args.length-6]);
        for(int i=0;i<2;i++)
            if(NativeThumbCallbacks.objectMethod(g,methods+12+4*i)!=Integer.parseInt(args[args.length-5+i]))
                throw new AssertionError("tabla de métodos incorrecta");
        fails(()->NativeThumbCallbacks.objectMethod(g,methods+8));
        fails(()->NativeThumbCallbacks.objectMethod(g,methods+20));
        int result=Integer.parseInt(args[args.length-3]);
        for(int i=0;i<2;i++)
            if(NativeThumbCallbacks.objectResultWord(g,result+4*i)!=Integer.parseInt(args[args.length-2+i]))
                throw new AssertionError("resultado tipado incorrecto");
        fails(()->NativeThumbCallbacks.objectResultWord(g,result+8));
        System.out.println("PASS callback catalogs, typed object methods/results and read guards");
    }
}
