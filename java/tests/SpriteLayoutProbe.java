package com.gba2apk.game;
public final class SpriteLayoutProbe {
    public static void main(String[] args){
        int[] v=new int[args.length];
        for(int i=0;i<v.length;i++)v[i]=Integer.parseInt(args[i]);
        Game g=new Game(new byte[0]);g.ww(v[0]-4,0x78c);
        g.stepFrame(700000);
        if(g.R[7]!=0x76||g.R[0]!=v[9])throw new AssertionError("callback no ejecutado");
        int p=v[0];
        if(g.rw(p)!=v[2]||g.rw(p+4)!=v[3]||g.rw(p+8)!=v[4]||g.rw(p+16)!=v[5]||
            g.rw(p+20)!=v[1]||g.rw(p+28)!=v[6]||g.rh(p+64)!=v[7]||g.rh(p+66)!=v[8]||
            g.rw(p-4)!=0x78c)throw new AssertionError("plantilla alterada "+g.rw(p)+" "+g.rw(p+4)+" "+g.rw(p+8)+" "+g.rw(p+16)+" "+g.rw(p+20)+" "+g.rw(p+28)+" "+g.rh(p+64)+" "+g.rh(p+66));
        try{NativeSpriteLayout.oam0(g,v[1],v[4],false);throw new AssertionError("puntero OAM incorrecto");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        g.CPSR|=Game.CPSR_T;g.R[14]=0x08000241;g.R[15]=v[10]&~1;
        if(Program.run(g,v[10])==0||g.R[7]!=v[11])throw new AssertionError("asignación de callback perdida");
        System.out.println("PASS sprite attributes, live tile/palette tags and registered callbacks");
    }
}
