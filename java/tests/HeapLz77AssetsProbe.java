package com.gba2apk.game;

public final class HeapLz77AssetsProbe {
    public static void main(String[] args){
        int[] v=new int[args.length];
        for(int i=0;i<v.length;i++)v[i]=Integer.parseInt(args[i]);
        int len=v.length-3;
        for(int address:new int[]{0x02005400,(0x02040000-len)&~3,0}){
            Game g=new Game(new byte[0]);g.ww(v[0],address);
            if(address!=0){g.wb(address-1,0x5e);g.wb(address+len,0x5f);}
            g.stepFrame(700000);
            if(g.R[7]!=0x79||g.R[0]!=address||g.rw(v[1])!=len)
                throw new AssertionError("destino o tamaño tras asignación");
            if(address==0)continue;
            for(int i=0;i<len;i++)if(g.rb(address+i)!=v[3+i])
                throw new AssertionError("byte de recurso "+i);
            if(g.rb(address-1)!=0x5e||g.rb(address+len)!=0x5f)
                throw new AssertionError("escribió fuera de recurso");
        }
        for(int addr:new int[]{0x02005552,0x0203fffc,0x06000000}){
            Game g=new Game(new byte[0]);g.ww(v[0],addr);
            try{g.stepFrame(700000);throw new AssertionError("RAM inválida aceptada");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        }
        Game g=new Game(new byte[0]);
        try{g.rb(v[2]+1);throw new AssertionError("expuso byte de cabecera fuera de sitio");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        System.out.println("PASS strict LZ77 allocated output, exact size/read scope and dynamic destination bounds");
    }
}
