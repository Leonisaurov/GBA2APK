package com.gba2apk.game;
public final class VramBaseBiosProbe {
    public static void main(String[] args){
        int[] v=new int[args.length];for(int i=0;i<v.length;i++)v[i]=Integer.parseInt(args[i]);
        for(int n=0;n<2;n++)for(int mode=0;mode<4;mode++){
            Game g=new Game(new byte[0]);g.CPSR|=32;
            int offset=0x42+n*0x34,dst=v[3]+offset;
            g.R[0]=v[6+n];g.R[1]=dst;g.R[2]=v[3];g.R[v[4]]=offset;g.R[14]=v[2];
            g.wh(dst+v[5],0x55aa);
            if(mode==1)g.R[2]+=2;
            if(mode==2)g.R[1]+=2;
            if(mode==3)g.R[14]+=4;
            try{
                if(Program.run(g,v[1]|1)<=0||mode!=0)throw new AssertionError("wrong live guard");
            }catch(IllegalStateException e){
                if(mode==0||!e.getMessage().contains("cartucho no traducida"))throw e;
                continue;
            }
            for(int i=0;i<v[5];i++)if(g.rb(dst+i)!=((i*9+v[0]+36*n)&255))
                throw new AssertionError("VRAM byte "+i);
            if(g.rh(dst+v[5])!=0x55aa)throw new AssertionError("payload overwrote adjacent halfword");
        }
        System.out.println("PASS branched LZ77 sources and bounded dynamic VRAM writes");
    }
}
