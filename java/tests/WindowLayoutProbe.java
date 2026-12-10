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
        int k=3+2*v[2],table=v[k],geometry=v[k+1];
        for(int i=0;i<2;i++){
            int row=NativeWindowLayout.index0(g,table+i*4);
            if(row!=geometry+i*16||NativeWindowLayout.read0(g,row,0,4)!=v[k+2+i*2]||
                NativeWindowLayout.read0(g,row,4,4)!=v[k+3+i*2])throw new AssertionError("selector de ventana");
        }
        try{NativeWindowLayout.index0(g,table+8);throw new AssertionError("selector excedido");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        int entry=v[k+6];g.CPSR|=Game.CPSR_T;g.R[14]=0x08000241;g.R[15]=entry&~1;
        if(Program.run(g,entry)==0||g.R[7]!=v[k+7])throw new AssertionError("callback de ventana no traducido");
        System.out.println("PASS window templates, indexed geometry, bounded callbacks and read guards");
    }
}
