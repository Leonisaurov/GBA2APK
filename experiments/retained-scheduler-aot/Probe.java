package com.gba2apk.game;

final class Probe {
    static final int OWNER=0x02003100, ROW=0x02003200;
    public static void main(String[] args){
        final boolean isolated=args[0].equals("private");
        final boolean replacement=args[1].equals("rewrite");
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        Game g=new Game(new byte[0]);
        g.ww(OWNER,replacement?1:0);
        // Empty slot is part of the witness; it is never pre-authorized.
        if(g.rw(ROW)!=0)throw new AssertionError("slot not empty");
        if(isolated)SchedulerWitness.init(g);
        if(isolated&&JavaBlock0.run(g,SyntheticSites.WORKER)!=0)
            throw new AssertionError("private key leaked into ordinary dispatch");
        try{
            g.stepLogicFrame(300000);
            if(g.rw(ROW+4)!=8||g.rw(OWNER+12)!=0xc451b62d||g.R[14]!=SyntheticSites.FINISH||
                g.rw(OWNER+8)!=0x35a76c82)
                throw new AssertionError("counter or normal return not reached");
            if(isolated&&(replacement||SchedulerWitness.publishWrites!=1||
                SchedulerWitness.privateEntries!=1||SchedulerWitness.refusals!=0))
                throw new AssertionError("private publication accounting");
            System.out.println("completed: counter 8, real return marker and LR");
        }catch(IllegalStateException e){
            if(!isolated||!replacement||!e.getMessage().startsWith("bloque sin traducir PC=")||
               SchedulerWitness.publishWrites!=2||SchedulerWitness.privateEntries!=0||
               SchedulerWitness.refusals!=1||g.rw(ROW+4)!=7||g.rw(OWNER+12)!=0||
               g.rw(ROW)!=SyntheticSites.WORKER||g.rw(OWNER+8)!=0x35a76c82)
                 throw e;
            System.out.println("refused: same-value slot rewrite, counter 7, no return marker");
        }
    }
}
