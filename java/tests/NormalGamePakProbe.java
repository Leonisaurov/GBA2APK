package com.gba2apk.game;
public final class NormalGamePakProbe {
    private static void rejected(String reason,Runnable action){
        try{action.run();throw new AssertionError("unexpected cartridge read");}
        catch(IllegalStateException e){if(!e.getMessage().contains(reason))throw e;}
    }
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("requires detached execution");
        int output=Integer.parseInt(args[0]),ie=Integer.parseInt(args[1]),read=Integer.parseInt(args[2]),
            entry=Integer.parseInt(args[3]),reject=Integer.parseInt(args[4]);
        Game g=new Game(new byte[0]);
        g.wh(0x04000200,ie);g.ww(output,0x55aa55aa);
        g.R[8]=0x56789abc;g.R[9]=0x6543cdef;
        if(reject!=0){
            rejected("cartucho no traducida",()->g.stepLogicFrame(700000));
            if(g.rw(output)!=0x55aa55aa)throw new AssertionError("unrecognized mutable protocol falsely reported ROM");
            System.out.println("PASS unrecognized Game Pak command does not return an immutable result");
            return;
        }
        g.stepLogicFrame(700000);
        if(g.rw(output)!=0||g.rh(0x04000200)!=ie||g.R[4]!=0x71||g.R[6]!=0x59||
            g.R[8]!=0x56789abc||g.R[9]!=0x6543cdef||g.R[13]!=0x03007f00)
            throw new AssertionError("detector result, IE restoration or callee-saved state differ");
        rejected("cartucho no traducida",()->g.rw(0x08000000));
        g.CPSR|=Game.CPSR_T;g.R[15]=read;g.R[3]=0x08000000;
        if(Program.ENTRY!=entry||Program.run(g,read|1)==0||g.R[4]!=(0xea000000|((entry-0x08000008)>>2)))
            throw new AssertionError("not the original semantic ARM entry branch");
        g.R[15]=read;g.R[3]=0x08000004;
        rejected("cartucho no traducida",()->Program.run(g,read|1));
        g.wh(read,0);g.R[15]=read;g.R[3]=0x08000000;
        rejected("todavía no preparada",()->Program.run(g,read|1));
        System.out.println("PASS immutable Game Pak, exact return/IE/registers, guarded boot word and rewritten-code rejection");
    }
}
