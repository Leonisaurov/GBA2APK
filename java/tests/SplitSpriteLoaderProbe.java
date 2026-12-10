package com.gba2apk.game;
public final class SplitSpriteLoaderProbe {
    public static void main(String[] args){
        int[] v=new int[args.length];for(int i=0;i<v.length;i++)v[i]=Integer.parseInt(args[i]);
        for(int mode=0;mode<4;mode++){
            Game g=new Game(new byte[0]);g.CPSR|=32;
            int dest=0x02001000+32*v[0];g.R[0]=v[4];g.R[1]=dest;g.R[3]=v[3];g.R[4]=dest;g.R[5]=v[6];g.R[14]=v[2];
            g.wb(dest+v[5],0xa5);
            if(mode==1)g.R[3]+=8;
            if(mode==2)g.R[5]++;
            if(mode==3)g.R[4]+=32;
            if(mode!=0){
                try{Program.run(g,v[1]|1);throw new AssertionError("unproven sprite");
                }catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
                continue;
            }
            if(NativeCompressedSpriteSheets.field0(g,v[3],0)!=v[4]||Program.run(g,v[1]|1)<=0)
                throw new AssertionError("missing typed descriptor");
            for(int i=0;i<v[5];i++)if(g.rb(dest+i)!=((i*11+44+v[0])&255))
                throw new AssertionError("wrong decoded sprite byte");
            if(g.rb(dest+v[5])!=0xa5)throw new AssertionError("sprite overwrote guard");
        }
        System.out.println("PASS split sprite decoder writes an exact typed image and rejects live mismatches");
    }
}
