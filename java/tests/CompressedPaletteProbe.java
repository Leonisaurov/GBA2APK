package com.gba2apk.game;
public final class CompressedPaletteProbe {
    public static void main(String[] args){
        int[] v=new int[args.length];for(int i=0;i<v.length;i++)v[i]=Integer.parseInt(args[i]);
        Game g=new Game(new byte[0]);g.CPSR|=32;int d=0x02002400;
        int size=v[6];
        g.R[0]=v[4];g.R[1]=d;g.R[4]=v[3];g.R[5]=d;g.R[14]=v[2];g.wb(d+size,0xa5);
        if(NativeCompressedSpriteSheets.header0(g,v[3],v[4])!=((size<<8)|16)||
                NativeCompressedSpriteSheets.field0(g,v[3],6)!=v[5]||Program.run(g,v[1]|1)<=0)
            throw new AssertionError("palette descriptor/header");
        for(int i=0;i<size;i++)if(g.rb(d+i)!=((i*7+v[0])&127))throw new AssertionError("wrong decoded byte");
        if(g.rb(d+size)!=0xa5)throw new AssertionError("decoded bytes out of range");
        try{NativeCompressedSpriteSheets.header0(g,v[3]+8,v[4]);throw new AssertionError("unguarded header");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        System.out.println("PASS compressed RGB15 palette, guarded header and exact bytes");
    }
}
