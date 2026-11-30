package com.gba2apk.game;
public final class ThumbMaskSwitchProbe {
    public static void main(String[] args){
        int n=Integer.parseInt(args[0]),first=Integer.parseInt(args[1]);
        for(int i=-1;i<=n;i++){
            Game g=new Game(new byte[0]);g.R[2]=i;
            if(args.length>2)g.wb(Integer.parseInt(args[2]),i);
            g.stepLogicFrame(700000);
            if(i<0||i==n){
                if(g.R[7]!=0x7f)throw new AssertionError("default branch");
            }else if(g.R[7]!=0x50+i||g.R[0]!=first+4*i||(g.CPSR&32)==0)
                throw new AssertionError("bounded Thumb branch "+i);
        }
        System.out.println("PASS bounded Thumb switch after adjacent sign-subtraction constant");
    }
}
