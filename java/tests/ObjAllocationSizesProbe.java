package com.gba2apk.game;
public final class ObjAllocationSizesProbe {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached required");
        int pc=Integer.parseInt(args[0]),base=Integer.parseInt(args[1]),baseReg=Integer.parseInt(args[2]),out=Integer.parseInt(args[3]);
        for(int i=0;i<12;i++){
            Game g=new Game(new byte[0]);g.CPSR|=Game.CPSR_T;g.R[15]=pc&~1;g.R[baseReg]=base;g.R[0]=i*4;
            if(Program.run(g,pc)==0||g.R[out]!=Integer.parseInt(args[4+i]))
                throw new AssertionError("wrong OBJ size at "+i);
        }
        Game g=new Game(new byte[0]);
        for(int off:new int[]{-4,2,48}){
            g.CPSR|=Game.CPSR_T;g.R[15]=pc&~1;g.R[baseReg]=base;g.R[0]=off;
            try{Program.run(g,pc);throw new AssertionError("an invalid index read the derived OBJ table");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        }
        int ram=0x02002400;
        g.CPSR|=Game.CPSR_T;g.R[15]=pc&~1;g.R[baseReg]=ram;g.R[0]=4;g.ww(ram+4,0x9b7da2dc);
        if(Program.run(g,pc)==0||g.R[out]!=0x9b7da2dc)throw new AssertionError("wrong ordinary load fallback");
        System.out.println("PASS 12 OBJ size indices, invalid index and live RAM fallback");
    }
}
