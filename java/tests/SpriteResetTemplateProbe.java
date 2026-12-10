package com.gba2apk.game;
public final class SpriteResetTemplateProbe {
    public static void main(String[] args){
        int[] v=new int[args.length];
        for(int i=0;i<v.length;i++)v[i]=Integer.parseInt(args[i]);
        Game g=new Game(new byte[0]);g.ww(v[0]-4,0x99ccee);g.ww(v[0]+65*68,0x113355);
        g.stepFrame(700000);
        if(g.R[7]!=0x5a)throw new AssertionError("no terminó tabla sprites");
        for(int i=0;i<65;i++){
            for(int j=0;j<17;j++)if(g.rw(v[0]+68*i+4*j)!=v[3+j])
                throw new AssertionError("campo de sprite distinto "+i+"/"+j);
            if(i<64&&g.rb(v[1]+i)!=i)throw new AssertionError("orden distinto "+i);
        }
        if(g.rw(v[0]-4)!=0x99ccee||g.rw(v[0]+65*68)!=0x113355)
            throw new AssertionError("escritura fuera de registros");
        try{NativeSpriteResetTemplate.word0(g,v[2],v[0]+2,68,0);throw new AssertionError("destino desalineado");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        System.out.println("PASS 65 relocated sprite records and guarded destination");
    }
}
