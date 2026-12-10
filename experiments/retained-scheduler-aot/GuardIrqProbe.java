package com.gba2apk.game;

final class GuardIrqProbe {
    private static final int OWNER=RetainedSchedulerGuard.OWNER, ROW=RetainedSchedulerGuard.ROW;
    private static void ok(boolean yes,String label){if(!yes)throw new AssertionError(label);}
    public static void main(String[] args){
        ok(Program.NO_CARTRIDGE,"runtime cart");
        int variant=Integer.parseInt(args[0]);
        Game g=new Game(new byte[0]);
        g.ww(OWNER,variant);
        RetainedSchedulerGuard state=RetainedSchedulerGuard.enable(g);
        try{
            g.stepLogicFrame(300000);
            ok(variant==0&&state.opaqueIrqs==0&&state.privateEntries==1&&
                g.rw(ROW+4)==8&&g.rw(OWNER+12)==0xc451b62d,"clean private return");
            System.out.println("PASS no IRQ: callback and genuine return");
        }catch(IllegalStateException e){
            ok(variant!=0&&e.getMessage().startsWith("bloque sin traducir PC="),"unexpected runtime failure");
            ok(state.published==1&&state.opaqueIrqs==1&&state.irqWithPublication==1&&
                state.revocations==1&&state.refused==1&&state.privateEntries==0,
                "IRQ between retained publication and private entry");
            ok(g.rw(OWNER+16)==0xe74a321b&&g.rw(ROW)==SyntheticSites.WORKER&&
                g.rw(ROW+4)==7&&g.rw(OWNER+12)==0,"ISR completed; callback did not run");
            ok(state.slotWriteLanes==(variant==1?4:8),"ISR physical slot write lane evidence");
            System.out.println("PASS genuine opaque IRQ: "+(variant==1?"unchanged slot":"same-value mirror write")+" cannot authorize callback");
        }
    }
}
