package com.gba2apk.game;

final class GuardProbe {
    private static final int OWNER=RetainedSchedulerGuard.OWNER, ROW=RetainedSchedulerGuard.ROW;
    private static void require(boolean yes,String why){if(!yes)throw new AssertionError(why);}
    private static void forge(Game g){
        g.ww(OWNER+4,ROW);g.ww(ROW,SyntheticSites.WORKER);
        g.R[4]=OWNER;g.R[0]=ROW;g.R[1]=SyntheticSites.WORKER;
        g.R[14]=SyntheticSites.FINISH;g.R[15]=SyntheticSites.WORKER&~1;g.CPSR|=32;
        require(Program.run(g,SyntheticSites.WORKER)==0,"numeric PC and matching RAM are not authority");
    }
    public static void main(String[] args){
        require(Program.NO_CARTRIDGE,"runtime ROM");
        int rewrite=Integer.parseInt(args[0]);
        boolean stmia=args.length==2 && "--stmia".equals(args[1]);
        Game g=new Game(new byte[0]), foreign=new Game(new byte[0]);
        g.ww(OWNER,rewrite);
        RetainedSchedulerGuard proof=RetainedSchedulerGuard.enable(g);
        require(JavaBlock0.run(g,SyntheticSites.WORKER)==0,"public callback key leaked");
        forge(foreign); // no capability
        Game prefilled=new Game(new byte[0]);
        RetainedSchedulerGuard missing=RetainedSchedulerGuard.enable(prefilled);
        forge(prefilled); // opt-in alone plus matching physical bytes cannot mint
        require(missing.published==0&&missing.refused==1,"prefilled epoch");
        try{
            g.stepLogicFrame(300000);
            require(rewrite==0,"rewritten slot received callback");
            require(g.rw(ROW+4)==8&&g.rw(OWNER+12)==0xc451b62d&&g.R[14]==SyntheticSites.FINISH,"counter/return");
            require(proof.published==1&&proof.privateEntries==1&&proof.revocations==0&&proof.refused==0,"successful proof accounting");
            forge(foreign); // ready publication exists in a different instance
            require(Program.run(g,SyntheticSites.WORKER)==0&&proof.privateEntries==1,"grant replay");
            System.out.println("PASS holder-bound publication, real private return, no cross-instance or replay");
        }catch(IllegalStateException e){
            require(e.getMessage().startsWith("bloque sin traducir PC=")&&rewrite!=0,"unexpected failure");
            require(proof.published==1&&proof.privateEntries==0&&proof.revocations==1&&proof.refused==1,"revocation accounting");
            if(stmia) require(g.R[3]==(rewrite==2?0x02043208:0x02003208),"STMIA base writeback");
            require(g.rw(ROW)==SyntheticSites.WORKER&&g.rw(ROW+4)==7&&g.rw(OWNER+12)==0,"unchanged rewrite state");
            System.out.println("PASS same-value "+(rewrite==2?"mirror":"direct")+(stmia?" STMIA beat":" write")+" revoked the physical-slot epoch");
        }
    }
}
