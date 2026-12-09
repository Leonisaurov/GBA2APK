package com.gba2apk.game;

final class GeneratedArmEdgeProbe {
    private static void check(boolean pass,String why) {
        if(!pass)throw new AssertionError(why);
    }
    private static void fail(Game g) {
        try { g.stepLogicFrame(16); }
        catch(IllegalStateException e) {
            check(e.getMessage().startsWith("ARM edge permit"),e.toString());
            return;
        }
        throw new AssertionError("expected denial");
    }
    private static Game cold(int slot) {
        Game g=new Game(new byte[0]); g.R[ArmRelativeTableRegistration.INDEX_REGISTER]=slot;
        return g;
    }
    public static void main(String[] args) {
        for(int slot=0;slot<ArmRelativeTableRegistration.cellCount();slot++) {
            ArmRelativeTableRegistration.Cell c=ArmRelativeTableRegistration.cellAt(slot);
            Game g=cold(slot);
            g.stepLogicFrame(16);
            check(g.R[15]==c.nextKey && g.R[7]==0 && g.rw(c.address)==c.offset,"first real dispatch");
            g.stepLogicFrame(16);
            check(g.R[15]==c.nextKey+4 && g.R[7]==0x40+slot,"cross-frame private body");
            g.stepLogicFrame(16); g.stepLogicFrame(16);
            check(g.R[15]==c.nextKey+4 && g.R[7]==0x40+slot,"tail renews exact self edge");
            g.testEdges.interrupt(); fail(g);

            g=cold(slot);g.stepLogicFrame(16);
            g.ww(c.address+(c.bank==2?0x40000:0x8000),c.offset^4); fail(g);
            check(g.R[7]==0,"WRAM mutation did not execute marker");
            g=cold(slot);g.stepLogicFrame(16);
            g.R[ArmRelativeTableRegistration.RESULT_REGISTER]^=4; fail(g);
            check(g.R[7]==0,"result mutation did not execute marker");
            g=cold(slot);g.stepLogicFrame(16);g.CPSR|=32;fail(g);
            g=cold(slot);g.R[15]=c.nextKey;fail(g);
        }
        Game g=cold(-1);g.stepLogicFrame(16);g.stepLogicFrame(16);
        check(g.R[15]==ArmRelativeTableRegistration.FALLBACK_KEY&&g.R[7]==0,"unsigned guard fallback");
    }
}
