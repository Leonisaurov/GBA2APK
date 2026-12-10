package com.gba2apk.game;

public final class SpritePaletteCatalogProbe {
    public static void main(String[] args){
        int[] v=new int[args.length];
        for(int i=0;i<v.length;i++)v[i]=Integer.parseInt(args[i]);
        for(int slot:new int[]{1,6,13}){
            Game g=new Game(new byte[0]);g.wb(v[0]+0x40,slot);
            g.stepFrame(700000);
            if(g.R[7]!=0x70)throw new AssertionError("no completó paletas de sprites");
            for(int i=3,n=0;i<v.length;i+=17,n++){
                int row=slot+n,base=v[1]+512+32*row;
                if(g.rh(v[0]+2*row)!=v[i])throw new AssertionError("etiqueta perdida");
                for(int x=0;x<16;x++){
                    int c=v[i+x+1];
                    if(g.rh(base+2*x)!=c||g.rh(base+1024+2*x)!=c)throw new AssertionError("paleta "+row);
                }
            }
            try{g.rw(v[2]);throw new AssertionError("descriptor expuesto");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        }
        System.out.println("PASS live OBJ slot allocation, tagged palettes, both RGB15 buffers and scope");
    }
}
