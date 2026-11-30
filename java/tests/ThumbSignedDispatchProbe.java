package com.gba2apk.game;
public final class ThumbSignedDispatchProbe {
    public static void main(String[] args){
        int limit=Integer.parseInt(args[0]),table=Integer.parseInt(args[1]),ram=0x02002100;
        for(int op=-limit;op<=2;op++){
            Game g=new Game(new byte[0]);g.R[1]=ram;g.R[4]=0x01a4;g.wh(ram,op);
            g.stepLogicFrame(700000);
            int expected=0x30+(op>=0?limit:op+limit);
            if(g.R[0]!=expected||g.R[7]!=0x7b)throw new AssertionError("signed callback "+op+" "+g.R[0]);
            for(int p:new int[]{table-4,table+2,table+4*(limit+1)}){
                try{NativeThumbCallbacks.flag0(g,p);throw new AssertionError("invalid signed selector");}
                catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
            }
        }
        System.out.println("PASS translated negative and nonnegative Thumb callback rows");
    }
}
