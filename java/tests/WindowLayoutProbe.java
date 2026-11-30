package com.gba2apk.game;
public final class WindowLayoutProbe {
    public static void main(String[] args){
        int[] v=new int[args.length];
        for(int i=0;i<v.length;i++)v[i]=Integer.parseInt(args[i]);
        Game g=new Game(new byte[0]);g.ww(v[0]-4,0x123450);g.ww(v[0]+384,0x123460);
        g.stepFrame(700000);
        if(g.R[7]!=0x6c)throw new AssertionError("no completó ventanas");
        for(int i=0;i<32;i++){
            int a=i<v[2]?v[3+2*i]:255,b=i<v[2]?v[4+2*i]:0;
            if(g.rw(v[0]+12*i)!=a||g.rw(v[0]+12*i+4)!=b||g.rw(v[0]+12*i+8)!=0)
                throw new AssertionError("registro de ventana "+i);
        }
        if(g.rw(v[0]-4)!=0x123450||g.rw(v[0]+384)!=0x123460)throw new AssertionError("escritura afuera");
        try{NativeWindowLayout.read0(g,v[1],2,1);throw new AssertionError("leyó campo opaco");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        System.out.println("PASS window templates, full blank reset, sentinel and read guards");
    }
}
