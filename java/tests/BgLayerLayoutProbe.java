package com.gba2apk.game;
public final class BgLayerLayoutProbe {
    public static void main(String[] args){
        int[] v=new int[args.length];
        for(int i=0;i<v.length;i++)v[i]=Integer.parseInt(args[i]);
        Game g=new Game(new byte[0]);g.ww(v[0]-4,0x335577);g.ww(v[0]+4*(v.length-2),0xaa8833);
        g.stepFrame(700000);
        if(g.R[7]!=0x6e)throw new AssertionError("no completó catálogo BG");
        for(int i=2;i<v.length;i++)if(g.rw(v[0]+4*(i-2))!=v[i])throw new AssertionError("capa "+i);
        if(g.rw(v[0]-4)!=0x335577||g.rw(v[0]+4*(v.length-2))!=0xaa8833)
            throw new AssertionError("escritura afuera");
        if(g.rh(v[0]+0x40)!=((v[v.length-1]>>>14)&1023))
            throw new AssertionError("segunda lectura no conservó el offset de azulejo");
        for(int i=2;i<v.length;i++)if(g.rb(v[0]+0x80+64*((v[i]>>>2)&3))!=1)
            throw new AssertionError("tercera lectura no marcó el banco de caracteres");
        try{NativeBgLayerLayout.row0(g,v[1],1);throw new AssertionError("cursor fuera de convenio");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        System.out.println("PASS BG catalog reconstructs every packed field without exposing ROM reads");
    }
}
