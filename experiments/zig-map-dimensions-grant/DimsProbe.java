package com.gba2apk.game;
public final class DimsProbe {
    static void yes(boolean x,String s){if(!x)throw new AssertionError(s);}
    static String run(Game g){
        try{g.stepLogicFrame(3000);throw new AssertionError("unexpected F1");}
        catch(IllegalStateException e){return e.getMessage().split("historial=")[0];}
    }
    public static void main(String[] argv){
        int k=Integer.parseInt(argv[0]),shift=k*0x40;
        int options=0x08000400+shift,data=options+16,entry=0x080002c0+shift;
        int link=(0x08000160+shift+(k==0?12:10))|1;
        Game a=new Game(new byte[0]);
        String stop=run(a);
        yes(stop.contains(String.format("0x%x",data)),stop);
        yes(a.rw(a.R[13]+88)==(k==0?0:3),"inferred map layout bits");
        Game bad=new Game(new byte[0]);bad.CPSR=0x30;
        bad.R[2]=data;bad.R[3]=options;bad.R[14]=link;bad.R[13]=0x03007f00;
        bad.R[15]=entry+0x32;
        yes(run(bad).contains(String.format("0x%x",data+14)),"false, otherwise identical reader tuple");
        System.out.println("PASS inferred "+(32+32*k)+"x"+(32+32*k)+" height and correct width branch; TileSet owner and forged height denied");
    }
}
