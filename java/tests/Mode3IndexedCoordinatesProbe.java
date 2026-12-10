package com.gba2apk.game;
public final class Mode3IndexedCoordinatesProbe {
    private static final int CELL=0x03000200, COORD=0x08000500, BANK=0x08000600;
    private static final int DISPATCH=0x08000a49, BLITTER=0x08000200;
    private static void need(boolean ok,String message){if(!ok)throw new AssertionError(message);}
    private static Game context(int index,int table,int board){
        Game g=new Game(new byte[0]);g.CPSR=0x3f;g.R[13]=0x03007f00;
        g.wh(0x04000000,0x0403);
        g.R[3]=index;g.R[4]=board;g.R[7]=table;
        g.R[1]=1;g.R[2]=index*4;
        return g;
    }
    private static int vram(int x,int y){return 0x06000000+2*(240*y+x);}
    public static void main(String[] args){
        need(Program.NO_CARTRIDGE,"must detach");
        for(int index:new int[]{0,3}){
            Game g=context(index,COORD,CELL);
            need(Program.run(g,DISPATCH)>0&&g.R[15]==BLITTER,"original direct draw");
            need(g.R[0]==BANK+20&&g.R[1]==8+(index%2)*4&&g.R[2]==8+(index/2)*2,"exact indexed coordinates");
            need(g.rw(CELL+index*4)==1,"original guest board store");
            g.stepLogicFrame(400000);
            int x=8+(index%2)*4,y=8+(index/2)*2;
            for(int pixel=0;pixel<8;pixel++)need(g.rh(vram(x+pixel%4,y+pixel/4))==0x2000+pixel,
                "update of one atlas member at expected position");
        }
        for(Game bad:new Game[]{context(4,COORD,CELL),context(-1,COORD,CELL),context(0,COORD+8,CELL),context(0,COORD,CELL+16)}){
            try{Program.run(bad,DISPATCH);throw new AssertionError("indexed coordinates escaped context");}
            catch(IllegalStateException ex){need(ex.getMessage().contains("lectura de cartucho no traducida"),"expected original rejection");}
        }
        for(int fault=0;fault<4;fault++){
            Game g=context(0,COORD,CELL);
            if(fault==3)g.R[1]=2; // physically adjacent image, not an atlas type
            Program.run(g,DISPATCH);
            if(fault==0)g.ww(CELL,0); // source remains type 1, live cell now type 0
            if(fault==1)g.R[1]+=1; // source remains valid but off geometry
            if(fault==2)g.R[7]+=8; // wrong table saved by callee
            try{g.stepLogicFrame(400000);throw new AssertionError("admitted unrelated update "+fault);}
            catch(IllegalStateException ex){need(ex.getMessage().contains("lectura de cartucho no traducida"),"unpredicted failure "+ex);}
        }
        System.out.println("PASS independent whole-grid and update bindings, exact draw, negative type/coordinate/owner");
    }
}
