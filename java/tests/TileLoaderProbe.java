package com.gba2apk.game;
public final class TileLoaderProbe {
    public static void main(String[] args){
        int[] v=new int[args.length];for(int i=0;i<v.length;i++)v[i]=Integer.parseInt(args[i]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected no cartridge");
        for(int n=0;n<2;n++){
            int dst=0x02000420+n*0x80,source=v[4+2*n],bytes=v[5+2*n];
            Game g=new Game(new byte[0]);g.CPSR|=0x20;
            g.ww(v[3]+4+16*n,dst-32);g.wb(dst-1,0xaa);g.wb(dst+bytes,0x55);
            g.R[0]=source;g.R[1]=dst;g.R[6]=0;g.R[8]=1;g.R[9]=n;g.R[10]=source;g.R[14]=v[2];
            if(Program.run(g,v[1]|1)<=0)throw new AssertionError("missing decoder veneer");
            for(int i=0;i<bytes;i++)if(g.rb(dst+i)!=((61+n*47+i*13+v[0])&255))
                throw new AssertionError("incorrect graphics byte "+i);
            if(g.rb(dst-1)!=0xaa||g.rb(dst+bytes)!=0x55||g.R[1]!=dst+bytes)
                throw new AssertionError("graphics wrote outside its exact range");
            for(int wrong=0;wrong<4;wrong++){
                Game bad=new Game(new byte[0]);bad.CPSR|=0x20;bad.ww(v[3]+4+16*n,dst-32);
                bad.R[0]=source;bad.R[1]=dst;bad.R[6]=0;bad.R[8]=1;bad.R[9]=n;bad.R[10]=source;bad.R[14]=v[2];
                if(wrong==0)bad.R[14]+=4;
                if(wrong==1)bad.R[6]=1;
                if(wrong==2)bad.R[10]+=4;
                if(wrong==3)bad.R[1]+=32;
                try{ Program.run(bad,v[1]|1);throw new AssertionError("unproven transfer accepted"); }
                catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
            }
        }
        System.out.println("PASS two LZ77 streams through a shared veneer, exact writes and live guards");
    }
}
