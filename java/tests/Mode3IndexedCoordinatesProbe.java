package com.gba2apk.game;
public final class Mode3IndexedCoordinatesProbe {
    private static final int CELL=0x03000200, COORD=0x08000500, BANK=0x08000600;
    private static final int DISPATCH=0x08000a49, BLITTER=0x08000200;
    private static void need(boolean ok,String message){if(!ok)throw new AssertionError(message);}
    private static Game context(int index,int table,int board){
        Game g=new Game(new byte[0]);
        g.R[3]=index;g.R[4]=board;g.R[7]=table;
        g.R[1]=1;g.R[2]=index*4;
        return g;
    }
    public static void main(String[] args){
        need(Program.NO_CARTRIDGE,"must detach");
        for(int index:new int[]{0,3}){
            Game g=context(index,COORD,CELL);
            need(Program.run(g,DISPATCH)>0&&g.R[15]==BLITTER,"original direct draw");
            need(g.R[0]==BANK+20&&g.R[1]==8+(index%2)*4&&g.R[2]==8+(index/2)*2,"exact indexed coordinates");
            need(g.rw(CELL+index*4)==1,"original guest board store");
        }
        for(Game bad:new Game[]{context(4,COORD,CELL),context(-1,COORD,CELL),context(0,COORD+8,CELL),context(0,COORD,CELL+16)}){
            try{Program.run(bad,DISPATCH);throw new AssertionError("indexed coordinates escaped context");}
            catch(IllegalStateException ex){need(ex.getMessage().contains("lectura de cartucho no traducida"),"expected original rejection");}
        }
        System.out.println("PASS single-cell indexed coordinate consumer, bounds, board/table owners and original side effect");
    }
}
