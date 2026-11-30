package com.gba2apk.game;
public final class WramMemberBiosProbe {
    public static void main(String[] args){
        int[] v=new int[args.length];
        for(int i=0;i<v.length;i++)v[i]=Integer.parseInt(args[i]);
        int len=v.length-2;
        for(int base:new int[]{0x02002400,0x02026000,(0x02040000-v[0]-len)&~3}){
            Game g=new Game(new byte[0]);g.R[5]=base;
            int dest=base+v[0];g.wb(dest-1,0x4b);g.wb(dest+len,0x79);
            g.stepFrame(700000);
            if(g.R[7]!=0x65||g.R[0]<=v[1]||g.R[1]!=dest+len||g.R[5]!=base)
                throw new AssertionError("ABI de miembro LZ77");
            for(int j=0;j<len;j++)if(g.rb(dest+j)!=v[j+2])throw new AssertionError("recurso alterado");
            if(g.rb(dest-1)!=0x4b||g.rb(dest+len)!=0x79)throw new AssertionError("escritura fuera");
        }
        for(int base:new int[]{0x02000102,0x02040000-v[0]-4,0x06000100}){
            Game g=new Game(new byte[0]);g.R[5]=base;
            try{g.stepFrame(700000);throw new AssertionError("destino fuera de convenio");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        }
        System.out.println("PASS exact member LZ77, runtime roots, untouched boundaries and rejections");
    }
}
