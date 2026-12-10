package com.gba2apk.game;
public final class Mode3CoordinateGridProbe {
    static void expect(boolean ok,String why){if(!ok)throw new AssertionError(why);}
    static final int CELL=0x03000200,COORD=0x08000500,LOOP=0x08000113,BLITTER=0x08000200;
    static Game loopContext(int cell,int coord){
        Game g=new Game(new byte[0]);
        g.R[5]=cell;g.R[6]=coord;g.R[7]=0x18;g.R[8]=0x08000400;g.R[9]=CELL+64;
        return g;
    }
    public static void main(String[] args){
        expect(Program.NO_CARTRIDGE,"must detach");
        for(int row:new int[]{0,6,15,16}){
            Game g=loopContext(CELL+row*4,COORD+row*8);
            boolean out=row==16;
            try{
                expect(Program.run(g,LOOP)>0,"loop is a generated dispatch target");
                expect(!out&&g.R[15]==BLITTER,"expected direct original blitter call");
                expect(g.R[1]==(row%4)*36+8&&g.R[2]==(row/4)*36+8,"coordinate guest arguments for cell "+row);
            }catch(IllegalStateException err){
                expect(out&&err.getMessage().contains("lectura de cartucho no traducida"),"unpredicted failure: "+err);
            }
        }
        Game wrongSource=loopContext(CELL,COORD+8);
        try{Program.run(wrongSource,LOOP);throw new AssertionError("accepted wrong paired cursor");}
        catch(IllegalStateException err){expect(err.getMessage().contains("lectura de cartucho no traducida"),"wrong cursor should fail closed");}
        System.out.println("PASS guest coordinate arguments; last row, neighbor, mismatched live cursor");
    }
}
