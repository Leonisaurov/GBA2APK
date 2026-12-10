package com.gba2apk.game;
public final class OamTemplateProbe {
    public static void main(String[] args){
        int[] v=new int[args.length];
        for(int i=0;i<v.length;i++)v[i]=Integer.parseInt(args[i]);
        int src=v[0],count=v[1];
        Game g=new Game(new byte[0]);g.R[0]=2;g.R[1]=7;g.wb(count,13);
        for(int i=0;i<128;i++){g.ww(src+8*i,0x55aa77cc);g.ww(src+8*i+4,0x3377aa99);}
        g.stepFrame(700000);
        if(g.R[7]!=0x68)throw new AssertionError("no terminó OAM");
        for(int i=0;i<128;i++){
            boolean init=(i>=2&&i<7)||(i>=10&&i<13);
            int first=init?v[3]|(v[4]<<16):0x55aa77cc,second=init?v[5]|(v[6]<<16):0x3377aa99;
            if(g.rw(src+8*i)!=first||g.rw(src+8*i+4)!=second||
                g.rw(0x07000000+8*i)!=first||g.rw(0x07000004+8*i)!=second)
                throw new AssertionError("registro OAM distinto "+i);
        }
        try{g.rw(v[2]);throw new AssertionError("lectura fuente sin prueba");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        Game bad=new Game(new byte[0]);bad.R[0]=0;bad.R[1]=129;
        try{bad.stepFrame(700000);throw new AssertionError("aceptó más de 128");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        System.out.println("PASS OAM sections, all 128 entries after flush, exact RGB-free attributes and guard");
    }
}
