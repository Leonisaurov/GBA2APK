package com.gba2apk.game;
public final class BgLayerLayoutProbe {
    public static void main(String[] args){
        int[] v=new int[args.length];
        for(int i=0;i<v.length;i++)v[i]=Integer.parseInt(args[i]);
        Game g=new Game(new byte[0]);g.ww(v[0]-4,0x335577);g.ww(v[0]+4*(v.length-5),0xaa8833);
        g.stepFrame(700000);
        if(g.R[7]!=0x6e)throw new AssertionError("no completó catálogo BG");
        for(int i=5;i<v.length;i++)if(g.rw(v[0]+4*(i-5))!=v[i])throw new AssertionError("capa "+i);
        if(g.rw(v[0]-4)!=0x335577||g.rw(v[0]+4*(v.length-5))!=0xaa8833)
            throw new AssertionError("escritura afuera");
        if(g.rh(v[0]+0x40)!=((v[v.length-1]>>>14)&1023))
            throw new AssertionError("segunda lectura no conservó el offset de azulejo");
        for(int i=5;i<v.length;i++)if(g.rb(v[0]+0x80+64*((v[i]>>>2)&3))!=1)
            throw new AssertionError("tercera lectura no marcó el banco de caracteres");
        try{NativeBgLayerLayout.row0(g,v[1],1);throw new AssertionError("cursor fuera de convenio");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        for(int i=0;i<v[3];i++)
            if(NativeBgLayerLayout.tile(g,v[2]+i*2)!=((i*147+23+v[4])|((i&3)<<10)|((i%8)<<12)))
                throw new AssertionError("tile index, flips or palette");
        for(int addr:new int[]{v[2]+1,v[2]+v[3]*2}){
            try{NativeBgLayerLayout.tile(g,addr);throw new AssertionError("unguarded tile address");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        }
        System.out.println("PASS BG layer fields and bounded tile maps without ROM");
    }
}
