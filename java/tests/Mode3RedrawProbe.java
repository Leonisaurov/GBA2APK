package com.gba2apk.game;
public final class Mode3RedrawProbe {
    static final int BOARD=0x03000200,COORD=0x08000500,BANK=0x08000700,LOOP=0x08000fd5;
    static void need(boolean ok,String why){if(!ok)throw new AssertionError(why);}
    static Game prepare(int row,int tile){
        Game g=new Game(new byte[0]);g.CPSR=0x3f;g.R[13]=0x03007f00;
        g.wh(0x04000000,0x0403);
        g.R[4]=COORD+row*8;g.R[5]=BOARD+row*4;g.R[6]=20;g.R[7]=BANK;g.R[9]=BOARD+64;
        if(row<16)g.ww(BOARD+row*4,tile);
        return g;
    }
    static int pos(int x,int y){return 0x06000000+2*(y*240+x);}
    public static void main(String[] args){
        need(Program.NO_CARTRIDGE,"must detach");
        Game g=prepare(15,1);need(Program.run(g,LOOP)>0,"dispatch");
        need(g.R[5]==BOARD+64&&g.R[0]==BANK+20&&g.R[1]==20&&g.R[2]==14,"postincremented exact draw");
        g.stepLogicFrame(400000);
        need(g.rh(pos(20,14))==0x2000&&g.rh(pos(23,15))==0x2007,"last cell pixels");
        for(int fault=0;fault<4;fault++){
            Game bad=prepare(fault==0?16:15,fault==3?2:1);
            if(fault==1)bad.R[4]-=8;
            try{
                Program.run(bad,LOOP);
                if(fault==2)bad.R[5]-=4;
                bad.stepLogicFrame(400000);
                throw new AssertionError("unowned redraw accepted "+fault);
            }catch(IllegalStateException e){need(e.getMessage().contains("lectura de cartucho no traducida"),"wrong rejection "+e);}
        }
        System.out.println("PASS original redraw coordinates and RGB555, rejects neighbor, wrong saved cursor and tile");
    }
}
