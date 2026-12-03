package com.gba2apk.game;

final class GuardDmaProbe {
    private static final int OWNER=RetainedSchedulerGuard.OWNER, ROW=RetainedSchedulerGuard.ROW;
    private static void ok(boolean yes,String label){if(!yes)throw new AssertionError(label);}
    public static void main(String[] args){
        ok(Program.NO_CARTRIDGE,"runtime cart");
        int variant=Integer.parseInt(args[0]);
        Game g=new Game(new byte[0]);
        g.ww(OWNER,variant);
        g.ww(ROW+8,0x4aed3612);
        RetainedSchedulerGuard state=RetainedSchedulerGuard.enable(g);
        try{
            g.stepLogicFrame(300000);
            ok(variant!=2&&state.opaqueIrqs==0&&state.privateEntries==1&&
                g.rw(ROW+4)==8&&g.rw(OWNER+12)==0xc451b62d,"private return");
            ok(state.published==1&&state.revocations==0&&state.slotWriteLanes==4&&state.postPublicationSlotLaneMask==0,"neighbor did not invalidate");
            ok(g.rw(ROW+8)==(variant==1?SyntheticSites.WORKER:0x4aed3612),"neighbor transfer evidence");
            System.out.println(variant==1?"PASS HBlank DMA mirror neighbor, private return":"PASS without DMA, private return");
        }catch(IllegalStateException e){
            ok(variant==2&&e.getMessage().startsWith("bloque sin traducir PC="),"unexpected failure");
            ok(state.published==1&&state.opaqueIrqs==0&&state.revocations==1&&state.privateEntries==0&&state.refused==1,
                "DMA-only invalidation");
            ok(state.slotWriteLanes==8&&state.postPublicationSlotLaneMask==15&&g.rw(ROW)==SyntheticSites.WORKER&&g.rw(ROW+4)==7&&
                g.rw(ROW+8)==0x4aed3612&&g.rw(OWNER+12)==0,"same-value DMA hit four more slot lanes");
            ok((g.rh(0x040000de)&0x8000)==0,"one-shot completed");
            System.out.println("PASS actual HBlank DMA mirror same-value write revoked slot grant, four physical lanes");
        }
    }
}
