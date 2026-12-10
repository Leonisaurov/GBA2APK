package com.gba2apk.game;

public final class CompressedSpriteSheetsProbe {
    public static void main(String[] args){
        int[] v=new int[args.length];
        for(int i=0;i<v.length;i++)v[i]=Integer.parseInt(args[i]);
        for(int scratch:new int[]{v[2],v[0]==0?v[2]:0x02036000}){
            Game g=new Game(new byte[0]);g.R[1]=scratch;g.wb(scratch-1,0x59);
            g.stepFrame(700000);
            if(g.R[7]!=0x6d)throw new AssertionError("no completó hojas de sprite");
            for(int i=8;i<v.length;i+=6){
                int dest=v[1]+8*v[i],first=v[i+2]|(v[i+3]<<8)|(v[i+4]<<16)|(v[i+5]<<24);
                if(g.rw(dest)!=first||g.rw(dest+4)!=(v[i+1]|(v[i]<<16)))throw new AssertionError("hoja "+v[i]);
            }
            if(g.rb(scratch-1)!=0x59)throw new AssertionError("escritura fuera");
            try{NativeCompressedSpriteSheets.field0(g,v[3]+1,0);throw new AssertionError("descriptor indebido");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        }
        if(v[0]!=0){
            Game g=new Game(new byte[0]);g.R[1]=0x0203fffc;
            try{g.stepFrame(700000);throw new AssertionError("scratch fuera de rango");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        }
        for(int i=0;i<2;i++){
            Game g=new Game(new byte[0]);int p=v[4]+8*i,src=v[5]+v[6]*i,dst=0x06010400;
            if(NativeCompressedSpriteSheets.raw0(g,p,0)!=src||NativeCompressedSpriteSheets.raw0(g,p,4)!=v[6]||
                NativeCompressedSpriteSheets.raw0(g,p,6)!=v[7])throw new AssertionError("descriptor gráfico");
            g.CPSR|=32;g.R[0]=src;g.R[1]=dst;g.R[2]=v[6]/2;g.R[5]=p;g.wh(dst+v[6],0x1234);
            NativeCompressedSpriteSheets.copyRaw0(g,0x08000201);
            g.swi(11,0x08000200);
            for(int j=0;j<v[6];j++)if(g.rb(dst+j)!=((v[0]*7+i*17+j*13)&255))throw new AssertionError("píxel "+j);
            if(g.rh(dst+v[6])!=0x1234)throw new AssertionError("se excedió el cuadro");
        }
        Game bad=new Game(new byte[0]);bad.R[0]=v[5];bad.R[1]=0x06010400;bad.R[2]=v[6]/2+1;bad.R[5]=v[4];
        NativeCompressedSpriteSheets.copyRaw0(bad,0x08000201);
        try{bad.rb(v[5]);throw new AssertionError("copió dimensión incorrecta");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        System.out.println("PASS compressed and selected raw sprite sheets with guarded VRAM");
    }
}
