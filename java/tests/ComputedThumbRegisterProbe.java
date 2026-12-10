package com.gba2apk.game;

public final class ComputedThumbRegisterProbe {
    public static void main(String[] args){
        Game g=new Game(new byte[0]);g.R[15]=Program.ENTRY&~1;
        final int target=Integer.parseInt(args[0]),marker=Integer.parseInt(args[1]),stop=Integer.parseInt(args[2]);
        for(int n=0;n<12;n++){
            int mode=(g.CPSR&Game.CPSR_T)!=0?1:0;
            if(g.R[15]==stop){
                if(mode!=(target&1)||g.R[0]!=marker)throw new AssertionError("wrong state or marker");
                return;
            }
            if(Program.run(g,(g.R[15]&~1)|mode)==0)throw new AssertionError("missing translated target");
        }
        throw new AssertionError("did not reach verified target");
    }
}
