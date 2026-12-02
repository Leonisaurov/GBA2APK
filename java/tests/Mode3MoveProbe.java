package com.gba2apk.game;
public final class Mode3MoveProbe {
    static final int BOARD=0x03000200,TABLE=0x08000580,SP=0x03007e00,LOOP=0x08000e3f;
    static void check(boolean yes,String reason){if(!yes)throw new AssertionError(reason);}
    static Game prepare(int order,int row){
        Game g=new Game(new byte[0]);g.CPSR=0x3f;g.R[13]=SP;g.R[14]=0x08000d01;
        int at=TABLE+64*order+16*row;
        g.R[1]=row;g.R[6]=BOARD;g.R[7]=at;g.R[11]=at+8;
        g.ww(SP,at+4);g.ww(SP+4,at+12);g.ww(SP+88,4*order);
        for(int i=0;i<16;i++)g.ww(BOARD+4*i,120+i);
        return g;
    }
    static int correct(int order,int row,int lane){
        if(order==0)return lane*4+row;
        if(order==1)return row*4+lane;
        if(order==2)return 15-(row*4+lane);
        return (3-lane)*4+row;
    }
    public static void main(String[] args){
        check(Program.NO_CARTRIDGE,"must detach");
        for(int order=0;order<4;order++)for(int row:new int[]{0,3}){
            Game g=prepare(order,row);
            check(Program.run(g,LOOP)>0,"original direction loop not generated");
            check(g.R[2]==4*correct(order,row,0),"first lane");
            check(g.rw(SP+64)==4*correct(order,row,1),"second lane");
            check(g.rw(SP+8)==correct(order,row,2),"third lane");
            check(g.rw(SP+52)==correct(order,row,3),"fourth lane");
        }
        for(int fault=0;fault<4;fault++){
            Game g=prepare(1,3);
            if(fault==0)g.R[7]+=4; // next lane is legal elsewhere, not here
            if(fault==1)g.ww(SP+88,0); // a different real direction
            if(fault==2)g.R[1]=4;
            if(fault==3)g.ww(SP,0x080005c0); // valid table address, wrong lane
            try{Program.run(g,LOOP);throw new AssertionError("escaped movement source "+fault);}
            catch(IllegalStateException e){check(e.getMessage().contains("lectura de cartucho no traducida"),"wrong rejection "+e);}
        }
        System.out.println("PASS exact movement order/line/lane, eight contexts, neighbor, direction and range controls");
    }
}
