package com.gba2apk.game;
public final class VramOffsetBiosProbe {
    private static final int VIDEO=0x06000000;
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("necesita modo sin ROM");
        int[] v=new int[args.length];
        for(int i=0;i<v.length;i++)v[i]=Integer.parseInt(args[i]);
        final int len1=v[2],len2=v.length-3-len1;
        for(int[] cells:new int[][]{{0x80,0x440},{0xc40,0x18000-2*len2}}){
            Game g=new Game(new byte[0]);g.wh(0x04000000,0x0403);
            g.R[0]=cells[0];g.R[1]=cells[1];
            for(int j=0;j<len1+1;j++)g.wh(VIDEO+cells[0]+2*j,0x6a6a);
            for(int j=0;j<len2;j++)g.wh(VIDEO+cells[1]+2*j,0x5b5b);
            g.stepFrame(700000);
            if(g.R[7]!=0x6b||g.R[0]<=v[1]||g.R[1]!=VIDEO+cells[1]+2*len2)
                throw new AssertionError("no retornaron ambos SWI");
            for(int i=0;i<len1;i++)if(g.rh(VIDEO+cells[0]+2*i)!=v[3+i])throw new AssertionError("primera imagen");
            for(int i=0;i<len2;i++)if(g.rh(VIDEO+cells[1]+2*i)!=v[3+len1+i])throw new AssertionError("segunda imagen");
            if(g.rh(VIDEO+cells[0]+2*len1)!=0x6a6a)throw new AssertionError("escribió fuera de rango");
        }
        for(int off:new int[]{1,-2,0x18000-2}){
            Game g=new Game(new byte[0]);g.R[0]=off;g.R[1]=0x440;
            try{g.stepFrame(700000);throw new AssertionError("VRAM fuera del convenio");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        }
        System.out.println("PASS relative LZ77 pair at distinct VRAM offsets and guarded edges");
    }
}
