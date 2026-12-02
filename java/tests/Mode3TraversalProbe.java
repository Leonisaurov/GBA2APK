package com.gba2apk.game;
public final class Mode3TraversalProbe {
    static final int BOARD=0x03000200,TABLE=0x08000580,ENTRY=0x08000c01,LOOP=0x08000c09;
    static void need(boolean b,String why){if(!b)throw new AssertionError(why);}
    static Game state(boolean canMove){
        Game g=new Game(new byte[0]);g.CPSR=0x3f;g.R[13]=0x03007f00;g.R[14]=0x08000d01;
        for(int i=0;i<16;i++)g.ww(BOARD+4*i,1+i);
        if(canMove)g.ww(BOARD,0);
        return g;
    }
    static int result(boolean canMove){
        Game g=state(canMove);
        int dispatch=ENTRY;
        for(int steps=0;steps<200&&dispatch!=0x08000d01;steps++){
            need(Program.run(g,dispatch)>0,"missing original dispatch "+Integer.toHexString(dispatch));
            dispatch=g.R[15]|1;
        }
        need(dispatch==0x08000d01,"did not return");
        return g.R[0];
    }
    public static void main(String[] args){
        need(Program.NO_CARTRIDGE,"must detach");
        need(result(false)==-1,"filled distinct board, no legal pairs");
        need(result(true)==0,"empty cell permits movement");
        for(int fault=0;fault<3;fault++){
            Game g=state(false);
            g.R[1]=fault==0?64:fault==1?4:0;
            g.R[3]=BOARD;g.R[6]=TABLE+(fault==2?64:0);
            try{Program.run(g,LOOP);throw new AssertionError("unproved table cursor "+fault);}
            catch(IllegalStateException e){need(e.getMessage().contains("lectura de cartucho no traducida"),"wrong rejection "+e);}
        }
        System.out.println("PASS exact board availability, empty and full, cursor stride and outside-order mutants");
    }
}
