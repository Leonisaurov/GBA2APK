package com.gba2apk.game;
public final class BoundedScalarFieldsProbe {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached program required");
        Game g=new Game(new byte[0]);g.stepLogicFrame(700000);
        for(int i=0;i<3;i++)if(g.R[5+i]!=Integer.parseInt(args[i]))
            throw new AssertionError("compiled scalar "+i+": "+g.R[5+i]+" != "+args[i]);
        int alternate=Integer.parseInt(args[3]),ram=0x02001500;
        g.R[2]=ram;g.R[3]=1;g.R[15]=alternate&~1;
        g.wb(ram+1,(byte)0xe1);g.wh(ram+2,0x1546);g.ww(ram+4,0x29194763);
        if(Program.run(g,alternate)==0||g.R[5]!=-31||g.R[6]!=0x1546||g.R[7]!=0x29194763)
            throw new AssertionError("ordinary alternate entry must read runtime RAM");
        System.out.println("PASS detached signed byte, unsigned halfword and bounded word in three guarded sites");
    }
}
