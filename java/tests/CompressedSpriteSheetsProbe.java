package com.gba2apk.game;

public final class CompressedSpriteSheetsProbe {
    public static void main(String[] args){
        int[] v=new int[args.length];
        for(int i=0;i<v.length;i++)v[i]=Integer.parseInt(args[i]);
        for(int scratch:new int[]{v[2],v[0]==0?v[2]:0x02036000}){
            Game g=new Game(new byte[0]);g.R[1]=scratch;g.wb(scratch-1,0x59);
            g.stepFrame(700000);
            if(g.R[7]!=0x6d)throw new AssertionError("no completó hojas de sprite");
            for(int i=4;i<v.length;i+=6){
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
        System.out.println("PASS sprite sheet size/tag, real decoded tiles and guarded scratch");
    }
}
