package com.gba2apk.game;
public final class SaveSectionLayoutProbe {
    public static void main(String[] args){
        int[] v=new int[args.length];
        for(int i=0;i<v.length;i++)v[i]=Integer.parseInt(args[i]);
        int dir=v[0],base=v[1],count=(v.length-4)/2;
        Game g=new Game(new byte[0]);
        for(int i=0;i<3;i++)g.ww(base+4*i,0x02004000+i*0x4000);
        for(int i=0;i<count;i++)g.wh(dir+8*i+6,0xa57e);
        g.ww(dir-4,0x1234abcd);g.ww(dir+8*count,0x5678cdef);
        g.stepFrame(700000);
        if(g.R[7]!=0x67)throw new AssertionError("no terminó directorio");
        for(int i=0;i<count;i++){
            int group=i==0?0:i<v[3]?1:2;
            if(g.rw(dir+8*i)!=0x02004000+group*0x4000+v[4+2*i]||
                g.rh(dir+8*i+4)!=v[5+2*i]||g.rh(dir+8*i+6)!=0xa57e)
                throw new AssertionError("registro de guardado "+i);
        }
        if(g.rw(dir-4)!=0x1234abcd||g.rw(dir+8*count)!=0x5678cdef)
            throw new AssertionError("registro fuera de rango");
        try{NativeSaveSectionLayout.field0(g,v[2]+4,dir+16,v[3]-2,0,1);throw new AssertionError("cursor inválido");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        System.out.println("PASS typed save section directory, live RAM provenance and untouched padding");
    }
}
