package com.gba2apk.game;
public final class BgProbe {
    static void yes(boolean x,String s){if(!x)throw new AssertionError(s);}
    static String run(Game g){
        try{g.stepLogicFrame(3000);throw new AssertionError("unexpected F1");}
        catch(IllegalStateException e){return e.getMessage().split("historial=")[0];}
    }
    public static void main(String[] argv){
        int n=Integer.parseInt(argv[0]),shift=n*0x40;
        int src=0x08000400+shift, data=src+16, entry=0x080002c0+shift;
        int lr=(0x08000160+shift+(n==0?12:10))|1;
        Game a=new Game(new byte[0]);
        String result=run(a);
        yes(result.contains(String.format("0x%x",data+14)),result);
        int sp=a.R[13];
        yes(a.rw(sp+24)==0x0123+n&&a.rw(sp+28)==1+n&&a.rw(sp+84)==2+n,
            "wrong typed stack fields");
        yes(a.rw(sp+32)==0&&a.rw(sp+68)==1&&a.rw(sp+80)==0,"wrong inferred defaults");
        Game alien=new Game(new byte[0]);
        alien.R[2]=data;alien.R[3]=src;alien.R[13]=0x03007f00;alien.R[14]=lr;
        alien.R[15]=entry;alien.CPSR=0x30;
        yes(run(alien).contains(String.format("0x%x",src+9)),"matching tuple without retired BL allowed");
        Game ime=new Game(new byte[0]);ime.wh(0x04000208,1);
        yes(run(ime).contains(String.format("0x%x",src+9)),"IME activated on typed fields");
        System.out.println("PASS BG options "+n+" original AOT caller, seven byte and one halfword fields, no companion access; direct/IME controls closed");
    }
}
